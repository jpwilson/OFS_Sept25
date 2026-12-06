from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pathlib import Path
import logging
import re
import sys
import time
import uuid

from .core.config import settings
from .core.database import engine, Base
from .api import auth, events, users, comments, likes, upload, locations, geocoding, custom_groups, share_links, stripe_api, email_api, invitations, media_engagement, tag_profiles, event_tags, relationships, feedback, admin, admin_analytics, ai_creator, ai_public, family_notes, contact, activity, link_preview

# Configure logging for Vercel (stdout capture)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)]
)
logger = logging.getLogger("ofs")

# Tables are managed by migrations, not created on startup
# Base.metadata.create_all(bind=engine)  # Removed to avoid connection exhaustion in serverless

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    openapi_url=f"{settings.API_V1_STR}/openapi.json"
)

# Configure CORS - origins can be set via CORS_ORIGINS environment variable
origins = [origin.strip() for origin in settings.CORS_ORIGINS.split(",")] if settings.CORS_ORIGINS else ["http://localhost:5173"]
print(f"CORS Origins configured: {origins}")  # Debug logging

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Demo account write-blocking middleware (safety net)
DEMO_WRITE_ALLOWLIST = {
    "/api/v1/auth/demo-login",
    "/api/v1/contact",  # public: anyone may write to support
}

@app.middleware("http")
async def block_demo_writes(request: Request, call_next):
    """Block all write operations for demo accounts as a safety net."""
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        path = request.url.path
        if path not in DEMO_WRITE_ALLOWLIST:
            # Check auth header for demo user
            auth_header = request.headers.get("authorization", "")
            if auth_header.startswith("Bearer "):
                token = auth_header[7:]
                try:
                    from .core.security import decode_token
                    payload = decode_token(token)
                    if payload:
                        user_id_str = payload.get("sub")
                        if user_id_str:
                            from .core.database import SessionLocal
                            from .models.user import User as UserModel
                            db = SessionLocal()
                            try:
                                user_id = int(user_id_str)
                                user = db.query(UserModel).filter(UserModel.id == user_id).first()
                                if user and getattr(user, 'is_demo_account', False):
                                    from fastapi.responses import JSONResponse
                                    return JSONResponse(
                                        status_code=403,
                                        content={"detail": "Demo accounts cannot perform this action. Sign up for your own account!"}
                                    )
                            except (ValueError, TypeError):
                                pass  # Not a legacy token, let it through
                            finally:
                                db.close()
                except Exception:
                    pass  # Auth parsing failed, let normal auth handle it

    return await call_next(request)


# Share-link tokens are secrets: a path that carries one is logged without it.
_TOKEN_PATH = re.compile(re.escape(settings.API_V1_STR) + r"(/(?:preview/)?share/).*",
                         re.DOTALL | re.IGNORECASE)
# Preview cards answer the same headers every time, so they get no request ID.
_PREVIEW_PATH = f"{settings.API_V1_STR}/preview/"


def loggable_path(path: str) -> str:
    """The request path with any share-link token replaced by [redacted]."""
    return _TOKEN_PATH.sub(lambda m: f"{settings.API_V1_STR}{m.group(1)}[redacted]", path)


# Request logging middleware with correlation IDs
@app.middleware("http")
async def log_requests(request: Request, call_next):
    # Get or generate correlation ID
    request_id = request.headers.get("X-Request-ID", str(uuid.uuid4())[:8])
    start_time = time.time()

    # Log request start (skip health checks to reduce noise)
    path = request.url.path
    if path not in ["/", "/health", "/debug/env"]:
        logger.info(f"[{request_id}] START {request.method} {loggable_path(path)}")

    try:
        response = await call_next(request)
        duration = time.time() - start_time

        # Log request completion (skip health checks)
        if path not in ["/", "/health", "/debug/env"]:
            logger.info(f"[{request_id}] END {response.status_code} in {duration:.3f}s")

        # Add correlation ID to response headers for debugging
        if not path.startswith(_PREVIEW_PATH):
            response.headers["X-Request-ID"] = request_id
        return response

    except Exception as e:
        duration = time.time() - start_time
        logger.error(f"[{request_id}] FAILED after {duration:.3f}s: {type(e).__name__}: {e}")
        raise

app.include_router(auth.router, prefix=settings.API_V1_STR)
app.include_router(events.router, prefix=settings.API_V1_STR)
app.include_router(users.router, prefix=settings.API_V1_STR)
app.include_router(activity.router, prefix=settings.API_V1_STR)
app.include_router(comments.router, prefix=settings.API_V1_STR)
app.include_router(likes.router, prefix=settings.API_V1_STR)
app.include_router(upload.router, prefix=settings.API_V1_STR)
app.include_router(locations.router, prefix=settings.API_V1_STR)
app.include_router(geocoding.router, prefix=settings.API_V1_STR)
app.include_router(custom_groups.router, prefix=f"{settings.API_V1_STR}/custom-groups", tags=["custom-groups"])
app.include_router(share_links.router, prefix=settings.API_V1_STR, tags=["share-links"])
app.include_router(stripe_api.router, prefix=settings.API_V1_STR, tags=["stripe"])
app.include_router(email_api.router, prefix=settings.API_V1_STR, tags=["email"])
app.include_router(invitations.router, prefix=settings.API_V1_STR, tags=["invitations"])
app.include_router(media_engagement.router, prefix=settings.API_V1_STR, tags=["media-engagement"])
app.include_router(tag_profiles.router, prefix=settings.API_V1_STR, tags=["tag-profiles"])
app.include_router(tag_profiles.claims_router, prefix=settings.API_V1_STR, tags=["tag-profile-claims"])
app.include_router(event_tags.router, prefix=settings.API_V1_STR, tags=["event-tags"])
app.include_router(event_tags.tag_requests_router, prefix=settings.API_V1_STR, tags=["tag-requests"])
app.include_router(event_tags.search_router, prefix=settings.API_V1_STR, tags=["tag-search"])
app.include_router(relationships.router, prefix=settings.API_V1_STR, tags=["relationships"])
app.include_router(family_notes.router, prefix=settings.API_V1_STR, tags=["family-notes"])
app.include_router(family_notes.details_router, prefix=settings.API_V1_STR, tags=["family-details"])
app.include_router(feedback.router, prefix=settings.API_V1_STR, tags=["feedback"])
app.include_router(admin.router, prefix=settings.API_V1_STR, tags=["admin"])
app.include_router(admin_analytics.router, prefix=settings.API_V1_STR, tags=["admin-analytics"])
app.include_router(ai_creator.router, prefix=settings.API_V1_STR, tags=["ai-creator"])
app.include_router(ai_public.router, prefix=settings.API_V1_STR, tags=["ai-public"])
app.include_router(contact.router, prefix=settings.API_V1_STR, tags=["contact"])
app.include_router(link_preview.router, prefix=settings.API_V1_STR, tags=["link-preview"])

# Mount static files for serving uploaded images (only if directory exists)
# In production (Vercel), files will be served from Supabase Storage instead
upload_dir = Path(settings.UPLOAD_DIR)
if upload_dir.exists() and upload_dir.is_dir():
    app.mount("/uploads", StaticFiles(directory=str(upload_dir)), name="uploads")

@app.get("/")
def read_root():
    return {"message": "Our Family Socials API", "version": settings.VERSION}

@app.get("/health")
def health_check():
    return {"status": "healthy"}
