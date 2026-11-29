from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, Request
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional, List
from ..core.database import get_db
from ..core.security import verify_password, get_password_hash, create_access_token
from ..core.supabase_auth import validate_supabase_token
from ..models.user import User
from ..schemas.user import UserCreate, UserLogin, UserResponse, Token
from ..services.email_service import send_welcome_email
from ..models.invited_viewer import InvitedViewer
from ..models.follow import Follow
from sqlalchemy import func

router = APIRouter(prefix="/auth", tags=["auth"])

# Demo login rate limiting (in-memory, resets on deploy)
_demo_login_attempts: dict = {}  # {ip: [(timestamp, success), ...]}
DEMO_MAX_ATTEMPTS = 5
DEMO_WINDOW_SECONDS = 900  # 15 minutes


class DemoLoginRequest(BaseModel):
    password: str


@router.post("/demo-login", response_model=Token)
def demo_login(request_data: DemoLoginRequest, request: Request, db: Session = Depends(get_db)):
    """Login to the demo account with a password. Rate limited to 5 attempts per 15 minutes."""
    import time

    # Rate limiting by IP
    client_ip = request.client.host if request.client else "unknown"
    now = time.time()

    # Clean old attempts
    if client_ip in _demo_login_attempts:
        _demo_login_attempts[client_ip] = [
            t for t in _demo_login_attempts[client_ip]
            if now - t < DEMO_WINDOW_SECONDS
        ]
    else:
        _demo_login_attempts[client_ip] = []

    # Check rate limit
    failed_attempts = len(_demo_login_attempts.get(client_ip, []))
    if failed_attempts >= DEMO_MAX_ATTEMPTS:
        print(f"[DEMO-LOGIN] Rate limited IP: {client_ip}")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again in 15 minutes."
        )

    # Find demo account
    demo_user = db.query(User).filter(
        User.is_demo_account == True,
        User.is_active == True
    ).first()

    if not demo_user or not demo_user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Demo account not configured"
        )

    # Verify password
    if not verify_password(request_data.password, demo_user.hashed_password):
        _demo_login_attempts.setdefault(client_ip, []).append(now)
        print(f"[DEMO-LOGIN] Failed attempt from {client_ip} ({failed_attempts + 1}/{DEMO_MAX_ATTEMPTS})")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password"
        )

    # Success — clear failed attempts for this IP
    _demo_login_attempts.pop(client_ip, None)

    access_token = create_access_token(data={"sub": str(demo_user.id)})
    print(f"[DEMO-LOGIN] Successful login from {client_ip}")

    return Token(
        access_token=access_token,
        token_type="bearer",
        user=UserResponse.model_validate(demo_user)
    )


# Legacy login rate limiting (in-memory, per IP, same limits as demo login)
_legacy_login_failures: dict = {}  # {ip: [timestamp, ...]}


@router.post("/login", response_model=Token)
def login(credentials: UserLogin, request: Request, db: Session = Depends(get_db)):
    import time

    client_ip = request.client.host if request.client else "unknown"
    now = time.time()
    recent = [t for t in _legacy_login_failures.get(client_ip, []) if now - t < DEMO_WINDOW_SECONDS]
    _legacy_login_failures[client_ip] = recent
    if len(recent) >= DEMO_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again in 15 minutes."
        )

    user = db.query(User).filter(User.email == credentials.email).first()

    if not user or not user.hashed_password or not verify_password(credentials.password, user.hashed_password):
        _legacy_login_failures.setdefault(client_ip, []).append(now)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password"
        )

    _legacy_login_failures.pop(client_ip, None)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user"
        )

    access_token = create_access_token(data={"sub": str(user.id)})

    return Token(
        access_token=access_token,
        token_type="bearer",
        user=UserResponse.model_validate(user)
    )

# Supabase Auth Integration

class SupabaseProfileCreate(BaseModel):
    """Schema for creating user profile after Supabase signup"""
    username: str
    display_name: Optional[str] = None
    supabase_token: str  # Supabase JWT token
    invite_token: Optional[str] = None  # Optional invitation token


@router.post("/supabase/create-profile", response_model=UserResponse)
def create_supabase_profile(
    profile_data: SupabaseProfileCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):
    """
    Create user profile after Supabase Auth signup

    Flow:
    1. User signs up via Supabase Auth on frontend
    2. Frontend gets Supabase JWT token
    3. Frontend calls this endpoint to create profile in our database
    4. We link the profile to Supabase auth_user_id
    """
    import uuid
    import traceback

    print("🔵 CREATE-PROFILE: Starting...")
    print(f"🔵 Username: {profile_data.username}")
    print(f"🔵 Display name: {profile_data.display_name}")

    # Validate Supabase token
    try:
        print("🔵 Validating Supabase token...")
        payload = validate_supabase_token(profile_data.supabase_token)
        auth_user_id_str = payload.get("sub")
        email = payload.get("email")

        print(f"🔵 Token valid! Auth user ID: {auth_user_id_str}")

        if not auth_user_id_str or not email:
            print("🔴 Missing sub or email in token")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid Supabase token - missing sub or email"
            )

        # Convert string UUID to uuid.UUID object
        try:
            auth_user_id = uuid.UUID(auth_user_id_str)
            print(f"🔵 Converted to UUID object: {auth_user_id}")
        except ValueError as e:
            print(f"🔴 Failed to convert auth_user_id to UUID: {e}")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid UUID format: {auth_user_id_str}"
            )

    except HTTPException:
        raise
    except Exception as e:
        print(f"🔴 Token validation error: {e}")
        print(traceback.format_exc())
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Token validation failed: {str(e)}"
        )

    # Check if profile already exists
    try:
        print("🔵 Checking if profile exists...")
        existing_user = db.query(User).filter(
            (User.auth_user_id == auth_user_id) |
            (User.email == email) |
            (User.username == profile_data.username)
        ).first()

        print(f"🔵 Existing user query result: {existing_user is not None}")

        if existing_user:
            if existing_user.auth_user_id == auth_user_id:
                # Profile already exists for this Supabase user
                print("🟢 Profile already exists, returning existing user")
                return UserResponse.model_validate(existing_user)
            else:
                print("🔴 Email or username already taken")
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Email or username already registered"
                )
    except HTTPException:
        raise
    except Exception as e:
        print(f"🔴 Database query error: {e}")
        print(traceback.format_exc())
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(e)}"
        )

    # Create new profile
    try:
        from datetime import datetime, timedelta

        print("🔵 Creating new user profile...")

        # Set trial dates: 30 days from now
        trial_start = datetime.utcnow()
        trial_end = trial_start + timedelta(days=30)

        user = User(
            email=email,
            username=profile_data.username,
            display_name=profile_data.display_name or profile_data.username,
            auth_user_id=auth_user_id,
            hashed_password=None,  # No password for Supabase Auth users
            subscription_tier='free',
            subscription_status='trial',
            trial_start_date=trial_start,
            trial_end_date=trial_end
        )

        print("🔵 Adding user to session...")
        db.add(user)

        print("🔵 Committing to database...")
        db.commit()

        print("🔵 Refreshing user object...")
        db.refresh(user)

        print(f"🟢 Profile created successfully! User ID: {user.id}")

        # Process invitation token if provided
        invitations_processed = []
        if profile_data.invite_token:
            try:
                # An email invitation is used once. A shared link (no email) is
                # reusable, as validate_invite_token says, whatever its status.
                invitation = db.query(InvitedViewer).filter(
                    InvitedViewer.invite_token == profile_data.invite_token,
                    (InvitedViewer.status == 'pending') | (InvitedViewer.invited_email == None)
                ).first()

                if invitation:
                    # Mark user as invited viewer
                    user.is_invited_viewer = True

                    if invitation.invited_email is None:
                        # The link stays pending for the next person; this sign-up
                        # is recorded on its own row (so the inviter stays linked).
                        invitation = InvitedViewer(
                            inviter_id=invitation.inviter_id,
                            invited_email=None,
                            invite_token=InvitedViewer.generate_token(),
                        )
                        db.add(invitation)

                    # Mark invitation as signed up
                    invitation.status = 'signed_up'
                    invitation.resulting_user_id = user.id
                    invitation.signed_up_at = datetime.utcnow()
                    db.flush()
                    invitations_processed.append(invitation)

                    print(f"🟢 Processed invitation from user {invitation.inviter_id}")
            except Exception as e:
                print(f"🟡 Failed to process invite token: {e}")

        # Other pending invitations to this email are left as they are: only the
        # inviter whose link was actually redeemed is connected automatically.
        # Anyone else can send the new member a follow request they may accept.

        # Auto-create BI-DIRECTIONAL Follow relationships for the redeemed invitation
        # Both the invitee follows the inviter AND the inviter follows the invitee
        for inv in invitations_processed:
            try:
                # 1. Invitee follows Inviter (already existed)
                existing_follow_1 = db.query(Follow).filter(
                    Follow.follower_id == user.id,
                    Follow.following_id == inv.inviter_id
                ).first()

                if not existing_follow_1:
                    follow_1 = Follow(
                        follower_id=user.id,
                        following_id=inv.inviter_id,
                        status='accepted',
                        invited_viewer_follow=True,
                        invitation_id=inv.id
                    )
                    db.add(follow_1)
                    print(f"🟢 Created follow: invitee {user.id} -> inviter {inv.inviter_id}")

                # 2. Inviter follows Invitee (NEW - bi-directional)
                existing_follow_2 = db.query(Follow).filter(
                    Follow.follower_id == inv.inviter_id,
                    Follow.following_id == user.id
                ).first()

                if not existing_follow_2:
                    follow_2 = Follow(
                        follower_id=inv.inviter_id,
                        following_id=user.id,
                        status='accepted',
                        invited_viewer_follow=True,
                        invitation_id=inv.id
                    )
                    db.add(follow_2)
                    print(f"🟢 Created follow: inviter {inv.inviter_id} -> invitee {user.id}")

            except Exception as e:
                print(f"🟡 Failed to create follow for invitation {inv.id}: {e}")

        # Commit invitation/follow changes
        if invitations_processed:
            db.commit()
            db.refresh(user)

        # Send welcome email
        try:
            background_tasks.add_task(
                send_welcome_email,
                to_email=email,
                username=profile_data.username
            )
            print("🟢 Welcome email queued")
        except Exception as e:
            print(f"🟡 Failed to queue welcome email: {e}")
            # Don't fail profile creation if email fails

        return UserResponse.model_validate(user)

    except Exception as e:
        print(f"🔴 Failed to create profile: {e}")
        print(traceback.format_exc())
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create profile: {str(e)}"
        )


class InviterInfo(BaseModel):
    username: str
    display_name: Optional[str] = None
    avatar_url: Optional[str] = None
    bio: Optional[str] = None
    event_count: int = 0
    follower_count: int = 0


class EventPreview(BaseModel):
    id: int
    title: str
    cover_image_url: Optional[str] = None
    start_date: str
    category: Optional[str] = None


class InviteValidationResponse(BaseModel):
    valid: bool
    inviter: Optional[InviterInfo] = None
    recent_events: List[EventPreview] = []
    invited_email: Optional[str] = None
    invited_name: Optional[str] = None
    message: Optional[str] = None
    # Legacy fields for backwards compatibility
    inviter_name: Optional[str] = None
    inviter_username: Optional[str] = None


@router.get("/validate-invite/{token}", response_model=InviteValidationResponse)
def validate_invite_token(token: str, db: Session = Depends(get_db)):
    """
    Validate an invitation token.
    Returns rich inviter info including avatar, bio, and recent events for the landing page.
    """
    from ..models.event import Event
    from ..models.follow import Follow

    invitation = db.query(InvitedViewer).filter(
        InvitedViewer.invite_token == token
    ).first()

    if not invitation:
        return InviteValidationResponse(
            valid=False,
            message="Invalid or expired invitation"
        )

    # For link-based invites, allow reuse (status stays 'pending')
    # For email-based invites, check if already used
    if invitation.status == 'signed_up' and invitation.invited_email is not None:
        return InviteValidationResponse(
            valid=False,
            message="This invitation has already been used"
        )

    # Get inviter details with full profile info
    inviter = db.query(User).filter(User.id == invitation.inviter_id).first()

    if not inviter:
        return InviteValidationResponse(
            valid=False,
            message="Inviter no longer exists"
        )

    # Get inviter's event count (published, non-deleted)
    event_count = db.query(Event).filter(
        Event.author_id == inviter.id,
        Event.is_published == True,
        Event.is_deleted == False
    ).count()

    # Get inviter's follower count (accepted follows)
    follower_count = db.query(Follow).filter(
        Follow.following_id == inviter.id,
        Follow.status == "accepted"
    ).count()

    # Get inviter's recent events (up to 3, most recent first).
    # This endpoint is public, so only stories an invited person could open once
    # they join (Public or Followers) may appear here.
    recent_events_query = db.query(Event).filter(
        Event.author_id == inviter.id,
        Event.is_published == True,
        Event.is_deleted == False,
        Event.privacy_level.in_(["public", "followers"])
    ).order_by(Event.start_date.desc()).limit(3).all()

    recent_events = [
        EventPreview(
            id=event.id,
            title=event.title,
            cover_image_url=event.cover_image_url,
            start_date=event.start_date.isoformat() if event.start_date else "",
            category=event.category
        )
        for event in recent_events_query
    ]

    inviter_info = InviterInfo(
        username=inviter.username,
        display_name=inviter.display_name or inviter.full_name,
        avatar_url=inviter.avatar_url,
        bio=inviter.bio,
        event_count=event_count,
        follower_count=follower_count
    )

    return InviteValidationResponse(
        valid=True,
        inviter=inviter_info,
        recent_events=recent_events,
        invited_email=invitation.invited_email,
        invited_name=invitation.invited_name,
        # Legacy fields for backwards compatibility
        inviter_name=inviter.display_name or inviter.username,
        inviter_username=inviter.username
    )
