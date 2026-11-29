"""
POST /contact: the public Contact form. No account needed. The message is emailed
to support with the sender as reply-to, and is never logged or stored.
"""
import html as _html
import re
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field

from ..services.email_service import send_email
from ..utils.rate_limit import SlidingWindowLimiter
from .feedback import _client_ip

router = APIRouter(tags=["contact"])

SUPPORT_EMAIL = "support@ourfamilysocials.com"
MESSAGES_PER_HOUR = 5

# Per warm instance (see rate_limit.py): enough to stop one client flooding support.
_ip_limiter = SlidingWindowLimiter(limit=MESSAGES_PER_HOUR, window_seconds=3600)
_email_limiter = SlidingWindowLimiter(limit=MESSAGES_PER_HOUR, window_seconds=3600)

_LINE_BREAKS = re.compile(r"[\x00-\x1f\x7f]+")


class ContactMessage(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    subject: Optional[str] = Field(default=None, max_length=150)
    message: str = Field(min_length=10, max_length=5000)
    website: Optional[str] = None  # hidden trap field: people leave it empty


def _one_line(value: str) -> str:
    return _LINE_BREAKS.sub(" ", value).strip()


@router.post("/contact")
def send_contact_message(body: ContactMessage, request: Request):
    if body.website:
        return {"ok": True}  # a bot filled the hidden field: send nothing

    sender = body.email.lower()
    if not _ip_limiter.allow(_client_ip(request)) or not _email_limiter.allow(sender):
        raise HTTPException(
            status_code=429,
            detail=f"You have sent {MESSAGES_PER_HOUR} messages in the last hour. Please try again later.",
        )

    name = _one_line(body.name)
    subject = _one_line(body.subject or "") or "Message from the Contact form"
    message_html = _html.escape(body.message).replace("\r\n", "\n").replace("\n", "<br>")
    html = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #333;">
        <p style="margin: 0 0 8px 0;"><strong>From:</strong> {_html.escape(name)} &lt;{_html.escape(sender)}&gt;</p>
        <p style="margin: 0 0 16px 0;"><strong>Subject:</strong> {_html.escape(subject)}</p>
        <p style="margin: 0; line-height: 1.6;">{message_html}</p>
        <p style="margin: 24px 0 0 0; color: #888; font-size: 13px;">Sent from the Contact form. Reply to this email to answer.</p>
    </div>
    """

    result = send_email(
        to=SUPPORT_EMAIL,
        subject=f"Contact: {subject} (from {name})",
        html=html,
        reply_to=sender,
    )
    if isinstance(result, dict) and result.get("error"):
        raise HTTPException(
            status_code=503,
            detail=f"Your message could not be sent just now. Please try again, or email {SUPPORT_EMAIL}.",
        )
    return {"ok": True}
