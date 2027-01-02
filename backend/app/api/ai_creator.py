from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from html import escape
from typing import List, Optional
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from sqlalchemy import func
import json
import re
import logging

from ..core.config import settings
from ..core.deps import require_not_demo
from ..core.database import get_db
from ..models.user import User
from ..models.ai_usage_log import AIUsageLog
from ..models.app_setting import AppSetting

logger = logging.getLogger("ofs")

router = APIRouter(prefix="/admin/ai", tags=["ai-creator"])

DAILY_LIMIT = 5                  # stories and questions, a day
DAILY_TRANSCRIBE_LIMIT = 20      # voice notes, a day: counted apart, so talking never uses up writing

DEFAULT_AI_MODEL = "anthropic/claude-sonnet-5-6"   # the app setting "ai_model" overrides it
# whisper-1 shuts down on 2027-02-26 (developers.openai.com/api/docs/deprecations)
TRANSCRIBE_MODEL = "gpt-transcribe"
TRANSCRIBE_FALLBACK = "whisper-1"
STORY_MAX_TOKENS = 16000         # thinking counts towards it
AI_TIMEOUT_SECONDS = 140         # the browser gives up at 150

# Request limits (AI cost control)
MAX_PHOTOS_PER_REQUEST = 100     # larger requests are refused (the model rejects >100 images anyway)
MAX_IMAGES_TO_MODEL = 40         # images actually sent to the model per request
MAX_REQUEST_TEXT = 10000         # longest user text accepted; the prompt uses the first 5000
MAX_INTERVIEW_ANSWERS = 10
MAX_ANSWER_TEXT = 2000           # per interview question or answer, in the prompt
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # Whisper's own upload limit

ALLOWED_CATEGORIES = [
    "Birthday", "Anniversary", "Vacation", "Family Gathering", "Holiday",
    "Graduation", "Wedding", "Baby", "Achievement", "Project",
    "Daily Life", "Milestone", "Custom"
]


# --- Helpers ---

def check_ai_access(user: User):
    """Check if user has access to AI features (paid, trial, or superuser)."""
    if user.is_superuser:
        return
    if user.has_active_subscription():
        return
    if user.get_trial_status() == 'active':
        return
    raise HTTPException(
        status_code=403,
        detail="AI Assist requires an active subscription or free trial."
    )


def reserve_ai_use(user: User, action_type: str, db: Session):
    """Count one AI use before the model is called. Superusers have no daily limit.

    Voice notes have their own allowance; stories and questions share the other.

    The check and the usage row share one transaction, and the user's row is locked
    first (SELECT ... FOR UPDATE), so a second parallel request from the same user
    waits until the first has committed its row and then sees it. The use stays
    counted whatever happens afterwards, so failed or abandoned calls count too.
    Call this only after everything that can fail without reaching the model
    (input checks, API key) has passed.
    """
    db.query(User.id).filter(User.id == user.id).with_for_update().one()

    if not user.is_superuser:
        today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
        talking = action_type == "transcribe"
        limit = DAILY_TRANSCRIBE_LIMIT if talking else DAILY_LIMIT
        kind = AIUsageLog.action_type == "transcribe"
        usage_count = db.query(func.count(AIUsageLog.id)).filter(
            AIUsageLog.user_id == user.id,
            AIUsageLog.created_at >= today_start,
            kind if talking else ~kind
        ).scalar()

        if usage_count >= limit:
            db.rollback()
            what = "voice note" if talking else "AI"
            raise HTTPException(
                status_code=429,
                detail=f"Daily {what} limit reached ({limit}/day). Try again tomorrow."
            )

    db.add(AIUsageLog(user_id=user.id, action_type=action_type, created_at=datetime.utcnow()))
    db.commit()


def ensure_model_configured(provider: str):
    """Refuse before counting a use when the model cannot be called at all."""
    key = settings.OPENROUTER_API_KEY if provider == "openrouter" else settings.ANTHROPIC_API_KEY
    if not key:
        name = "OpenRouter" if provider == "openrouter" else "Anthropic"
        raise HTTPException(status_code=500, detail=f"{name} API key not configured")


def images_for_model(photos: list) -> list:
    """At most MAX_IMAGES_TO_MODEL photos, spread evenly across the list."""
    n = len(photos)
    if n <= MAX_IMAGES_TO_MODEL:
        return list(photos)
    step = n / MAX_IMAGES_TO_MODEL
    return [photos[int(i * step)] for i in range(MAX_IMAGES_TO_MODEL)]


SYSTEM_PROMPT = """You are a family storyteller for "Our Family Socials", a private family social network.

CONTENT GUIDELINES:
- All content must be family-appropriate and suitable for all ages
- Never include violent, sexual, discriminatory, or inappropriate content
- Maintain a warm, positive, celebratory tone
- If photos appear to show anything inappropriate, describe the scene neutrally and focus on the family context
- Never speculate about private matters, health conditions, or personal conflicts
- Do not invent names for people: use generic terms like "the family", "everyone", "the group" unless the user provides names

PHOTO ANALYSIS:
- Look carefully at each photo and describe only what you can actually see (people, settings, activities, weather, food)
- If a place is provided for a photo, use it naturally

TRUTH:
- The story is the author's. State names, relationships, feelings, reasons, conversations and events only if the author said them
- Never guess how people are related or which place a photo shows
- When the author said little, write a short story. Do not pad it

WRITING STYLE:
- When the author's own words are given, build the story from them: keep their phrases, their humour and their order, and fix only stumbles, repeats and grammar
- Write in the first person, as the author telling their family
- Plain, warm and specific. No greeting-card phrases
- Give it a shape when there is enough to tell: a beginning, the best moments, an ending"""


def validate_user_text(text: str) -> str:
    """Sanitize and cap user input."""
    if not text:
        return ""
    return text.strip()[:5000]


def get_ai_model_config(db: Session):
    """Get configured AI model from app_settings. Returns (model_id, provider)."""
    setting = db.query(AppSetting).filter(AppSetting.key == "ai_model").first()
    model_key = setting.value if setting else DEFAULT_AI_MODEL

    if model_key.startswith("openrouter/"):
        return model_key.replace("openrouter/", ""), "openrouter"
    else:
        return model_key.replace("anthropic/", ""), "anthropic"


class StoryCutShort(Exception):
    """The model stopped before it finished, so the answer cannot be used."""


def call_ai_model(model_id: str, provider: str, system_prompt: str, content, max_tokens: int = 4096, schema: Optional[dict] = None):
    """Call the configured AI model (Anthropic or OpenRouter). Blocking: run it in a thread.

    schema: a JSON schema for the answer. Claude is held to it; any other model gets
    the shape from the prompt alone.
    """
    if provider == "openrouter":
        if not settings.OPENROUTER_API_KEY:
            raise HTTPException(status_code=500, detail="OpenRouter API key not configured")

        import openai
        client = openai.OpenAI(
            base_url="https://openrouter.ai/api/v1",
            api_key=settings.OPENROUTER_API_KEY,
            timeout=AI_TIMEOUT_SECONDS,
            max_retries=0,
        )

        # Convert Anthropic content format to OpenAI format
        openai_content = []
        for block in content:
            if block["type"] == "text":
                openai_content.append({"type": "text", "text": block["text"]})
            elif block["type"] == "image":
                openai_content.append({
                    "type": "image_url",
                    "image_url": {"url": block["source"]["url"]}
                })

        response = client.chat.completions.create(
            model=model_id,
            max_tokens=max_tokens,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": openai_content}
            ]
        )
        if response.choices[0].finish_reason == "length":
            raise StoryCutShort("length")
        return response.choices[0].message.content.strip()

    # Anthropic (default)
    if not settings.ANTHROPIC_API_KEY:
        raise HTTPException(status_code=500, detail="Anthropic API key not configured")

    import anthropic
    client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY, timeout=AI_TIMEOUT_SECONDS, max_retries=0)
    request = dict(
        model=model_id,
        max_tokens=max_tokens,
        system=system_prompt,
        messages=[{"role": "user", "content": content}],
    )
    extra = {"output_config": {"format": {"type": "json_schema", "schema": schema}}} if schema else {}
    try:
        response = client.messages.create(**request, **extra)
    except anthropic.BadRequestError as e:
        # a model that does not take a schema still gets the shape from the prompt
        if not extra:
            raise
        logger.warning(f"Structured answer refused, asking without it: {e}")
        response = client.messages.create(**request)
    if response.stop_reason not in ("end_turn", "stop_sequence"):
        raise StoryCutShort(response.stop_reason)
    # thinking blocks come first; the answer is the last text block
    return next(b.text for b in reversed(response.content) if b.type == "text").strip()


def read_json_answer(text: str) -> dict:
    """The model's JSON, with or without a markdown fence around it."""
    fenced = re.search(r"```(?:json)?\s*\n(.*?)\n\s*```", text, flags=re.DOTALL)
    return json.loads(fenced[1] if fenced else text)


# --- Schemas ---

class PhotoData(BaseModel):
    image_url: str = Field(max_length=2048)
    place_name: Optional[str] = Field(default=None, max_length=500)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    timestamp: Optional[str] = Field(default=None, max_length=64)


class InterviewAnswer(BaseModel):
    question: str = Field(max_length=MAX_REQUEST_TEXT)
    answer: str = Field(max_length=MAX_REQUEST_TEXT)


class GenerateStoryRequest(BaseModel):
    photos: List[PhotoData] = Field(max_length=MAX_PHOTOS_PER_REQUEST)
    user_text: str = Field(default="", max_length=MAX_REQUEST_TEXT)
    # What the author said or typed, apart from the outline in user_text
    author_words: str = Field(default="", max_length=MAX_REQUEST_TEXT)
    interview_answers: Optional[List[InterviewAnswer]] = Field(default=None, max_length=MAX_INTERVIEW_ANSWERS)


class GenerateStoryResponse(BaseModel):
    suggested_title: str
    story_html: str
    photo_captions: List[dict]
    suggested_category: str
    location_name: Optional[str] = None
    original_text: str
    # Found in author_words, each backed by a quote from it
    date: Optional[str] = None
    people: List[str] = []


class GenerateQuestionsRequest(BaseModel):
    photos: List[PhotoData] = Field(max_length=MAX_PHOTOS_PER_REQUEST)
    user_text: str = Field(default="", max_length=MAX_REQUEST_TEXT)


class GenerateQuestionsResponse(BaseModel):
    questions: List[str]
    context_summary: str


class ClusterPhotoMeta(BaseModel):
    id: int
    timestamp: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    width: Optional[int] = 0
    height: Optional[int] = 0
    has_camera_exif: bool = True


class ClusterPhotosRequest(BaseModel):
    photos: List[ClusterPhotoMeta]


# --- Endpoints ---

@router.post("/cluster-photos")
async def cluster_photos_endpoint(
    request: ClusterPhotosRequest,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Cluster a batch of photo metadata (timestamps + GPS, no images) into
    candidate albums for Smart Import.

    Deterministic — no AI tokens are spent, so this does NOT count against the
    daily AI limit. Payload for 300 photos is ~30KB of metadata.
    """
    check_ai_access(current_user)

    if len(request.photos) > 500:
        raise HTTPException(status_code=400, detail="Too many photos (max 500 per import)")

    from ..utils.photo_clustering import cluster_photos
    try:
        return cluster_photos([p.model_dump() for p in request.photos])
    except Exception as e:
        logger.error(f"Photo clustering failed: {e}")
        raise HTTPException(status_code=500, detail="Could not analyze these photos. Please try again.")


@router.post("/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Turn a voice note into text (OpenAI)."""
    check_ai_access(current_user)

    if not settings.OPENAI_API_KEY:
        raise HTTPException(status_code=500, detail="OpenAI API key not configured")

    # Read the uploaded audio file (refuse anything over Whisper's own limit)
    audio_bytes = await file.read(MAX_AUDIO_BYTES + 1)
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Recording is too long to transcribe.")

    reserve_ai_use(current_user, "transcribe", db)

    def listen(client, model):
        # A named file: OpenAI tells the format from the extension
        return client.audio.transcriptions.create(
            model=model, file=(file.filename or "recording.webm", audio_bytes)
        ).text

    def transcribe():
        import openai

        client = openai.OpenAI(api_key=settings.OPENAI_API_KEY, timeout=AI_TIMEOUT_SECONDS, max_retries=1)
        try:
            return listen(client, TRANSCRIBE_MODEL)
        except (openai.NotFoundError, openai.BadRequestError, openai.PermissionDeniedError) as e:
            logger.warning(f"{TRANSCRIBE_MODEL} refused the recording, trying {TRANSCRIBE_FALLBACK}: {type(e).__name__}")
            return listen(client, TRANSCRIBE_FALLBACK)

    try:
        return {"text": await run_in_threadpool(transcribe)}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Transcription failed: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Transcription failed. Please try again.")


STORY_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["title", "category", "blocks", "place", "date", "people"],
    "properties": {
        "title": {"type": "string"},
        "category": {"type": "string", "enum": ALLOWED_CATEGORIES},
        "blocks": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["type", "text", "photo", "search"],
                "properties": {
                    "type": {"type": "string", "enum": ["chapter", "heading", "text", "photo", "place"]},
                    "text": {"type": "string"},
                    "photo": {"type": "integer"},
                    "search": {"type": "string"},
                },
            },
        },
        "place": {
            "type": "object", "additionalProperties": False, "required": ["name", "quote"],
            "properties": {"name": {"type": "string"}, "quote": {"type": "string"}},
        },
        "date": {
            "type": "object", "additionalProperties": False, "required": ["iso", "quote"],
            "properties": {"iso": {"type": "string"}, "quote": {"type": "string"}},
        },
        "people": {"type": "array", "items": {"type": "string"}},
    },
}

STORY_INSTRUCTIONS = f"""Return the story as a list of blocks, in reading order:
- "chapter": a main heading, in "text". Chapters become the table of contents. One per day for a trip, or per part of the event. A short story needs only one or two
- "heading": a smaller heading inside a chapter, in "text". Only where a chapter is long
- "text": one paragraph of plain text, in "text". No HTML or markdown
- "photo": a photo's number in "photo", and a short caption in "text". Put each photo next to the words it belongs with. Use every photo exactly once
- "place": a place the author named, put just before the words about it. Its name as the author said it in "text", and in "search" the same place with its town, region and country for looking it up on a map. Only places the author actually said they were at, at most 12
Use 0 or "" for what a block does not need.

Also return:
- "title": short and specific to this story
- "category": one of {", ".join(ALLOWED_CATEGORIES)}
- "place": where it happened, and the author's exact words that say so in "quote". Both "" if they did not say
- "date": the day it happened (or started) as YYYY-MM-DD in "iso", only if the author's words settle the exact day, and those words in "quote". Otherwise both ""
- "people": names of people the author said were there, as they said them

Return ONLY valid JSON (no markdown, no code blocks), in this shape:
{{"title": "", "category": "", "blocks": [{{"type": "text", "text": "", "photo": 0, "search": ""}}], "place": {{"name": "", "quote": ""}}, "date": {{"iso": "", "quote": ""}}, "people": []}}"""


def was_said(quote, words: str) -> bool:
    """Is this in what the author said? Case, spacing and punctuation aside."""
    def plain(s):
        return " ".join(re.findall(r"\w+", str(s or "").lower()))
    q = plain(quote)
    return bool(q) and f" {q} " in f" {plain(words)} "


def build_story_html(blocks: list, photos: list, said: str, places: bool):
    """The model's blocks as the app's own HTML, and the captions.

    All text is escaped. Unknown or repeated photo numbers are dropped, and a photo
    the model left out goes beside its neighbour in time, so none is lost. Places are
    kept only if the author said them; the browser looks them up and makes each a
    map stop (compose.js).
    """
    parts, captions, used = [], [], set()
    for block in blocks:
        if not isinstance(block, dict):
            continue
        kind, text = block.get("type"), str(block.get("text") or "").strip()
        if kind == "photo":
            n = block.get("photo")
            if not isinstance(n, int) or not 1 <= n <= len(photos) or n in used:
                continue
            used.add(n)
            parts.append([n, f'<p><img src="{escape(photos[n - 1].image_url)}"></p>'])
            if text:
                captions.append({"image_url": photos[n - 1].image_url, "caption": text[:500]})
        elif not text:
            continue
        elif kind == "place":
            if places and was_said(text, said):
                search = str(block.get("search") or text)[:200]
                parts.append([0, f'<p data-ofs-place="{escape(search)}">{escape(text)}</p>'])
        elif kind in ("chapter", "heading"):
            tag = "h1" if kind == "chapter" else "h2"
            parts.append([0, f"<{tag}>{escape(text)}</{tag}>"])
        else:
            parts.append([0, "".join(f"<p>{escape(p.strip())}</p>" for p in text.split("\n") if p.strip())])
    for n, photo in enumerate(photos, 1):
        if n in used:
            continue
        placed = [(m, i) for i, (m, _) in enumerate(parts) if m]
        earlier = [x for x in placed if x[0] < n]
        later = [x for x in placed if x[0] > n]
        at = max(earlier)[1] + 1 if earlier else min(later)[1] if later else len(parts)
        parts.insert(at, [n, f'<p><img src="{escape(photo.image_url)}"></p>'])
    return "".join(html for _, html in parts), captions


@router.post("/generate-questions", response_model=GenerateQuestionsResponse)
async def generate_questions(
    request: GenerateQuestionsRequest,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Generate follow-up questions about photos to enrich the story."""
    check_ai_access(current_user)
    model_id, provider = get_ai_model_config(db)
    ensure_model_configured(provider)
    reserve_ai_use(current_user, "generate_questions", db)

    try:
        # Build photo info
        place_names = [p.place_name for p in request.photos if p.place_name]
        unique_places = list(dict.fromkeys(place_names))
        places_text = f" from: {', '.join(unique_places)}" if unique_places else ""

        user_text = validate_user_text(request.user_text)
        user_context = f'The user said: "{user_text}"' if user_text else "No description provided yet."

        question_prompt = f"""Look at these {len(request.photos)} family photos{places_text}.

{user_context}

Generate 3-5 follow-up questions that would help you write a richer, more personal family story about this event. Focus on:
- Who was there and their relationships
- What made this moment special or memorable
- Funny or unexpected moments
- How people were feeling
- Context that isn't visible in the photos

Return ONLY valid JSON (no markdown, no code blocks):
{{
  "questions": ["question 1", "question 2", ...],
  "context_summary": "Brief summary of what you see in the photos so far"
}}"""

        # Build content with images
        content = []
        for p in images_for_model(request.photos):
            content.append({
                "type": "image",
                "source": {"type": "url", "url": p.image_url}
            })
        content.append({"type": "text", "text": question_prompt})

        result = read_json_answer(await run_in_threadpool(
            call_ai_model, model_id, provider, SYSTEM_PROMPT, content, max_tokens=4000))

        return GenerateQuestionsResponse(
            questions=result.get("questions", []),
            context_summary=result.get("context_summary", "")
        )

    except json.JSONDecodeError as e:
        logger.error(f"Failed to parse questions response: {e}")
        raise HTTPException(status_code=500, detail="AI generated invalid response. Please try again.")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Question generation failed: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Question generation failed. Please try again.")


@router.post("/generate-story", response_model=GenerateStoryResponse)
async def generate_story(
    request: GenerateStoryRequest,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Generate an AI story from photos and optional text using Claude."""
    check_ai_access(current_user)
    model_id, provider = get_ai_model_config(db)
    ensure_model_configured(provider)
    reserve_ai_use(current_user, "generate_story", db)

    try:
        # Sort photos: those with timestamps first (chronologically), then those without
        photos_with_ts = []
        photos_without_ts = []
        for p in request.photos:
            if p.timestamp:
                photos_with_ts.append(p)
            else:
                photos_without_ts.append(p)

        photos_with_ts.sort(key=lambda p: p.timestamp)
        sorted_photos = photos_with_ts + photos_without_ts

        # Collect unique place names for the prompt
        place_names = [p.place_name for p in sorted_photos if p.place_name]
        unique_places = list(dict.fromkeys(place_names))  # preserve order, deduplicate

        # Build the photo descriptions for the text prompt (numbers, never URLs: the server builds the HTML)
        photo_descriptions = []
        for i, p in enumerate(sorted_photos, 1):
            ts = p.timestamp or "no timestamp"
            place = p.place_name or "unknown location"
            photo_descriptions.append(f"Photo {i}: {ts}, {place}")

        places_text = ""
        if unique_places:
            places_text = f" from a trip visiting: {', '.join(unique_places)}"

        user_text = validate_user_text(request.user_text)
        user_text_section = f'The user described the event:\n"{user_text}"' if user_text else "No description provided - generate from photos only."

        # Add interview answers if provided (3-shot mode)
        interview_section = ""
        if request.interview_answers:
            qa_lines = []
            for qa in request.interview_answers:
                if qa.answer.strip():
                    qa_lines.append(f"Q: {qa.question.strip()[:MAX_ANSWER_TEXT]}\nA: {qa.answer.strip()[:MAX_ANSWER_TEXT]}")
            if qa_lines:
                interview_section = f"\n\nThe user answered follow-up questions about this event:\n" + "\n\n".join(qa_lines)

        author_words = request.author_words.strip()
        words_section = (
            f'\n\nThe author\'s own words about it. Build the story from these:\n"""\n{author_words}\n"""'
            if author_words else ""
        )

        # Each image follows its number, so the model can name photos without copying URLs
        numbered = {id(p): i for i, p in enumerate(sorted_photos, 1)}
        model_photos = images_for_model(sorted_photos)
        attached_note = ""
        if len(model_photos) < len(sorted_photos):
            attached_note = (
                f"\nOnly {len(model_photos)} of the {len(sorted_photos)} photos are attached as images. "
                "For the others, rely on their timestamps, places and the photos taken around them, and leave the caption empty."
            )
        content = []
        for p in model_photos:
            content.append({"type": "text", "text": f"Photo {numbered[id(p)]}:"})
            content.append({"type": "image", "source": {"type": "url", "url": p.image_url}})
        content.append({"type": "text", "text": f"""Write a family story for "Our Family Socials", a private family social network.

{len(sorted_photos)} photos were provided{places_text}.

Photos (in time order where the time is known):
{chr(10).join(photo_descriptions)}{attached_note}

{user_text_section}{interview_section}{words_section}

{STORY_INSTRUCTIONS}"""})

        answer = await run_in_threadpool(
            call_ai_model, model_id, provider, SYSTEM_PROMPT, content,
            max_tokens=STORY_MAX_TOKENS, schema=STORY_SCHEMA)
        result = read_json_answer(answer)
        said = author_words or user_text
        story_html, photo_captions = build_story_html(
            result.get("blocks") or [], sorted_photos, said,
            places=bool(author_words) and not any(p.latitude is not None for p in sorted_photos))
        if not re.search(r"<(p|h1|h2)>[^<]", story_html):
            raise StoryCutShort("no text")

        # Validate category
        suggested_category = result.get("category", "Daily Life")
        if suggested_category not in ALLOWED_CATEGORIES:
            suggested_category = "Daily Life"

        place = result.get("place") or {}
        date = result.get("date") or {}
        iso = str(date.get("iso") or "")
        return GenerateStoryResponse(
            suggested_title=str(result.get("title") or "Untitled Event")[:200],
            story_html=story_html,
            photo_captions=photo_captions,
            suggested_category=suggested_category,
            location_name=place.get("name") if was_said(place.get("quote"), said) else None,
            original_text=request.user_text,
            date=iso if re.fullmatch(r"\d{4}-\d{2}-\d{2}", iso) and was_said(date.get("quote"), said) else None,
            people=[n for n in result.get("people") or [] if isinstance(n, str) and was_said(n, said)][:20],
        )

    except StoryCutShort as e:
        logger.error(f"Story not usable: {e}")
        raise HTTPException(status_code=500, detail="AI generated invalid response. Please try again.")
    except json.JSONDecodeError as e:
        logger.error(f"Failed to parse AI response as JSON: {e}")
        raise HTTPException(status_code=500, detail="AI generated invalid response. Please try again.")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Story generation failed: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Story generation failed. Please try again.")
