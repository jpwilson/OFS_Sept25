from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks
from sqlalchemy import case, exists, func
from sqlalchemy.orm import Session, joinedload
from typing import List, Optional
from datetime import datetime, timedelta
from pydantic import BaseModel
from ..core.database import get_db
from ..core.deps import get_current_user, get_current_user_optional, require_not_demo
from ..models.user import User
from ..models.follow import Follow
from ..models.user_mute import UserMute
from ..models.member_details import MemberDetails
from ..utils import follow_guard
from ..utils.family import birthday_fields
from ..services.email_service import send_follow_request_email, send_new_follower_email

router = APIRouter(prefix="/users", tags=["users"])

# Requests one member may make to follow another, counting withdrawn ones; the count is
# cleared when a request is accepted and when the person asked unblocks the asker.
MAX_FOLLOW_ASKS = 5

BLOCKING_NOT_READY = "Blocking isn't ready yet. Try again later."

# A follow request the requester withdrew. The row is kept so that requesting
# again within FOLLOW_REQUEST_EMAIL_INTERVAL does not email the person again.
CANCELLED_FOLLOW_STATUS = "cancelled"

FOLLOW_REQUEST_EMAIL_INTERVAL = timedelta(days=1)

class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    bio: Optional[str] = None
    avatar_url: Optional[str] = None
    banner_url: Optional[str] = None
    theme_preference: Optional[str] = None  # 'dark' or 'light'


class NotificationPreferencesUpdate(BaseModel):
    email_notifications_enabled: Optional[bool] = None
    notify_new_follower: Optional[bool] = None
    notify_new_comment: Optional[bool] = None
    notify_trial_reminder: Optional[bool] = None
    notify_event_shared: Optional[bool] = None
    notify_new_event_from_followed: Optional[bool] = None
    notify_invitee_new_event: Optional[bool] = None
    notify_tag_request: Optional[bool] = None

@router.get("/me")
def get_current_user_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get the current authenticated user's profile"""
    # Count PUBLISHED events by this user (exclude drafts and trash)
    from ..models.event import Event
    event_count = db.query(Event).filter(
        Event.author_id == current_user.id,
        Event.is_published == True,
        Event.is_deleted == False
    ).count()

    # Count followers and following (only accepted)
    follower_count = db.query(Follow).filter(
        Follow.following_id == current_user.id,
        Follow.status == "accepted"
    ).count()
    following_count = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.status == "accepted"
    ).count()

    # Auto-correct stale subscription states (Stripe webhook may have failed)
    from datetime import datetime
    state_corrected = False

    if current_user.subscription_status == 'canceled':
        should_expire = False
        if current_user.subscription_ends_at is None:
            should_expire = True
        elif current_user.subscription_ends_at < datetime.utcnow():
            should_expire = True

        if should_expire:
            print(f"[AUTO-CORRECT] User {current_user.id} ({current_user.username}): canceled -> expired (end date past or missing)")
            current_user.subscription_status = 'expired'
            current_user.subscription_tier = 'free'
            current_user.stripe_subscription_id = None
            state_corrected = True

    # A plan with a set end date and no Stripe subscription has nothing else to end it
    if (current_user.subscription_status == 'active'
            and current_user.subscription_tier in ('premium', 'family')
            and not current_user.has_active_subscription()):
        print(f"[AUTO-CORRECT] User {current_user.id}: active -> expired (set end date passed)")
        current_user.subscription_status = 'expired'
        current_user.subscription_tier = 'free'
        state_corrected = True

    if current_user.subscription_status == 'trial' and current_user.trial_end_date:
        if current_user.trial_end_date < datetime.utcnow():
            print(f"[AUTO-CORRECT] User {current_user.id} ({current_user.username}): trial -> expired (trial ended)")
            current_user.subscription_status = 'expired'
            state_corrected = True

    if state_corrected:
        db.commit()
        db.refresh(current_user)

    return {
        "id": current_user.id,
        "username": current_user.username,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "display_name": current_user.display_name,
        "bio": current_user.bio,
        "avatar_url": current_user.avatar_url,
        "banner_url": current_user.banner_url,
        "theme_preference": current_user.theme_preference or "dark",
        "subscription_tier": current_user.subscription_tier,
        "subscription_status": current_user.subscription_status,
        "subscription_started_at": current_user.subscription_started_at.isoformat() if current_user.subscription_started_at else None,
        "subscription_ends_at": current_user.subscription_ends_at.isoformat() if current_user.subscription_ends_at else None,
        "subscription_renews": current_user.subscription_renews(),
        "trial_end_date": current_user.trial_end_date.isoformat() if current_user.trial_end_date else None,
        "trial_days_remaining": current_user.get_trial_days_remaining(),
        "is_within_first_5_days": current_user.is_within_first_5_days(),
        "can_access_content": current_user.can_access_content(),
        "event_count": event_count,
        "follower_count": follower_count,
        "following_count": following_count,
        "created_at": current_user.created_at.isoformat() if current_user.created_at else None,
        "is_superuser": getattr(current_user, 'is_superuser', False) or False,
        "is_demo_account": getattr(current_user, 'is_demo_account', False) or False,
        **birthday_fields(db.get(MemberDetails, current_user.id)),
        **({"demo_event_ids": [e.id for e in db.query(Event.id).filter(Event.is_demo_showcase == True).all()]} if getattr(current_user, 'is_demo_account', False) else {})
    }

@router.get("/search/users")
def search_users(
    q: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Search for users by username or full name (members only)"""
    if not q or len(q) < 2:
        return []

    # Search by username or full_name (case-insensitive)
    search_term = f"%{q}%"
    users = db.query(User).filter(
        (User.username.ilike(search_term)) | (User.full_name.ilike(search_term))
    ).limit(20).all()

    results = []
    for user in users:
        results.append({
            "id": user.id,
            "username": user.username,
            "full_name": user.full_name,
            "avatar_url": user.avatar_url,
            "bio": user.bio
        })

    return results

@router.get("/{username}")
def get_user_profile(
    username: str,
    db: Session = Depends(get_db)
):
    """Get a user's profile by username"""
    from ..utils.privacy import is_user_subscription_active

    user = db.query(User).filter(User.username == username).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Count PUBLISHED events by this user (exclude drafts and trash)
    from ..models.event import Event
    event_count = db.query(Event).filter(
        Event.author_id == user.id,
        Event.is_published == True,
        Event.is_deleted == False
    ).count()

    # Count followers and following (only accepted)
    follower_count = db.query(Follow).filter(
        Follow.following_id == user.id,
        Follow.status == "accepted"
    ).count()
    following_count = db.query(Follow).filter(
        Follow.follower_id == user.id,
        Follow.status == "accepted"
    ).count()

    # Check if user's subscription is active (for showing "inactive member" message)
    is_active_member = is_user_subscription_active(user)

    return {
        "id": user.id,
        "username": user.username,
        "full_name": user.full_name,
        "bio": user.bio,
        "avatar_url": user.avatar_url,
        "banner_url": user.banner_url,
        "event_count": event_count,
        "follower_count": follower_count,
        "following_count": following_count,
        "created_at": user.created_at,
        "is_active_member": is_active_member
    }

def _name(user: User) -> str:
    return user.display_name or user.full_name or user.username


def _has_muted(db: Session, muter_id: int, muted_id: int) -> bool:
    # user_mutes may hold a pair more than once: EXISTS, never a join
    return db.query(exists().where(
        UserMute.muter_id == muter_id, UserMute.muted_user_id == muted_id)).scalar()


def _muted_requester():
    """True when the person asked has muted the asker, for a query over Follow rows."""
    return exists().where(
        UserMute.muter_id == Follow.following_id, UserMute.muted_user_id == Follow.follower_id)


def _asks_left(used: Optional[int]) -> Optional[int]:
    return None if used is None else max(MAX_FOLLOW_ASKS - used, 0)


def _asked_out(user: User) -> HTTPException:
    return HTTPException(status_code=409, detail=f"You can't ask to follow {_name(user)} again.")


@router.post("/{username}/follow")
def follow_user(
    username: str,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Ask to follow a user. After a decline or a withdrawal the member may ask again,
    MAX_FOLLOW_ASKS requests in all for the pair."""
    # Any member may ask to follow, whatever their plan: readers are free, and a reader whose
    # trial has ended must still be able to follow a new relative (decided 29 November 2026).

    # Get the user to follow
    user_to_follow = db.query(User).filter(User.username == username).first()

    if not user_to_follow:
        raise HTTPException(status_code=404, detail="User not found")

    if user_to_follow.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot follow yourself")

    state = follow_guard.pair_state(db, current_user.id, user_to_follow.id)
    if state.i_blocked:
        raise HTTPException(status_code=409, detail=f"Unblock {_name(user_to_follow)} first.")

    sent = {"message": f"Follow request sent to {username}", "status": "pending"}

    block = state.their_block
    if block is not None:
        # They blocked this member: the request only looks pending to the asker. No follow
        # row, no email, and the answers match an ordinary request.
        if block.request_shown == follow_guard.SHOWN_PENDING:
            return {"message": "Already following this user"}
        used = follow_guard.asks_used(state, None)
        if used >= MAX_FOLLOW_ASKS:
            raise _asked_out(user_to_follow)
        follow_guard.show_request(db, block, follow_guard.SHOWN_PENDING)
        follow_guard.record_ask(db, current_user.id, user_to_follow.id, used + 1)
        db.commit()
        return {**sent, "asks_left": _asks_left(used + 1)}

    # Check if already following
    existing_follow = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.following_id == user_to_follow.id
    ).first()

    used = follow_guard.asks_used(state, existing_follow)
    send_email = True
    if existing_follow and existing_follow.status in ("pending", "accepted"):
        return {"message": "Already following this user"}
    elif existing_follow and (existing_follow.status == CANCELLED_FOLLOW_STATUS or used is not None):
        # Asking again after a withdrawal or a decline (a decline only once the asks can
        # be counted). Email at most once a day per pair, so asking again and again
        # cannot be used to spam someone; created_at holds when the last emailed
        # request was made.
        if used is not None and used >= MAX_FOLLOW_ASKS:
            raise _asked_out(user_to_follow)
        now = datetime.utcnow()
        send_email = existing_follow.created_at is None or existing_follow.created_at <= now - FOLLOW_REQUEST_EMAIL_INTERVAL
        existing_follow.status = "pending"
        if send_email:
            existing_follow.created_at = now
    elif existing_follow:
        # A decline while the asks cannot be counted
        return {"message": "Already following this user"}
    else:
        if used is not None and used >= MAX_FOLLOW_ASKS:
            raise _asked_out(user_to_follow)
        # Create follow request (pending by default)
        follow = Follow(
            follower_id=current_user.id,
            following_id=user_to_follow.id,
            status="pending"
        )
        db.add(follow)

    if used is not None and not follow_guard.record_ask(db, current_user.id, user_to_follow.id, used + 1):
        used = None
    db.commit()

    # Send email notification to user being followed, never when they muted the asker
    if send_email and user_to_follow.email and not _has_muted(db, user_to_follow.id, current_user.id):
        # Check notification preferences
        should_notify = (
            (user_to_follow.email_notifications_enabled is None or user_to_follow.email_notifications_enabled) and
            (user_to_follow.notify_new_follower is None or user_to_follow.notify_new_follower)
        )
        if should_notify:
            requester_name = current_user.display_name or current_user.full_name or current_user.username
            background_tasks.add_task(
                send_follow_request_email,
                to_email=user_to_follow.email,
                username=user_to_follow.username,
                requester_name=requester_name
            )

    return {**sent, "asks_left": _asks_left(None if used is None else used + 1)}

@router.delete("/{username}/follow")
def unfollow_user(
    username: str,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Unfollow a user"""
    # Get the user to unfollow
    user_to_unfollow = db.query(User).filter(User.username == username).first()

    if not user_to_unfollow:
        raise HTTPException(status_code=404, detail="User not found")

    # Find and delete the follow relationship
    follow = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.following_id == user_to_unfollow.id
    ).first()

    if not follow or follow.status == CANCELLED_FOLLOW_STATUS:
        # A request that only looks pending because the other person blocked this member
        # is withdrawn the same way
        if follow_guard.clear_shown_request(db, user_to_unfollow.id, current_user.id):
            db.commit()
            return {"message": f"Unfollowed {username}"}
        return {"message": "Not following this user"}

    if follow.status == "pending":
        # Keep a cancelled request (ignored everywhere else, which only looks
        # at pending/accepted) so a new request soon after sends no new email
        follow.status = CANCELLED_FOLLOW_STATUS
    else:
        if follow.status != "accepted":
            # A declined request still counts towards MAX_FOLLOW_ASKS once its row is gone
            follow_guard.keep_asks(db, current_user.id, user_to_unfollow.id, 1)
        db.delete(follow)
    db.commit()

    return {"message": f"Unfollowed {username}"}

@router.get("/me/following")
def get_following(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get list of users the current user is following"""
    follows = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.status == "accepted"
    ).all()

    following_list = []
    for follow in follows:
        user = follow.following
        following_list.append({
            "id": user.id,
            "user_id": user.id,
            "username": user.username,
            "full_name": user.full_name,
            "avatar_url": user.avatar_url,
            "notify_new_events": follow.notify_new_events if follow.notify_new_events is not None else True
        })

    return following_list


@router.patch("/me/following/{user_id}/notify-events")
def toggle_event_notifications(
    user_id: int,
    notify: bool,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Toggle event notifications for a specific user you follow"""
    follow = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.following_id == user_id,
        Follow.status == "accepted"
    ).first()

    if not follow:
        raise HTTPException(status_code=404, detail="You are not following this user")

    follow.notify_new_events = notify
    db.commit()
    return {"success": True, "notify_new_events": notify}


@router.get("/me/followers")
def get_followers(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get list of users following the current user"""
    follows = db.query(Follow).filter(
        Follow.following_id == current_user.id,
        Follow.status == "accepted"
    ).all()

    followers_list = []
    for follow in follows:
        user = follow.follower
        followers_list.append({
            "id": user.id,
            "username": user.username,
            "full_name": user.full_name,
            "avatar_url": user.avatar_url,
            "is_close_family": follow.is_close_family,
            "status": follow.status
        })

    return followers_list

@router.patch("/me/followers/{user_id}/close-family")
def toggle_close_family(
    user_id: int,
    close_family: bool,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Mark or unmark a follower as close family"""
    # Find the follow relationship where user_id is following current_user
    follow = db.query(Follow).filter(
        Follow.follower_id == user_id,
        Follow.following_id == current_user.id,
        Follow.status == "accepted"
    ).first()

    if not follow:
        raise HTTPException(status_code=404, detail="Follower relationship not found")

    follow.is_close_family = close_family
    db.commit()

    return {"message": "Close family status updated", "is_close_family": close_family}

@router.get("/{username}/is-following")
def check_if_following(
    username: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Check if current user is following a specific user"""
    user = db.query(User).filter(User.username == username).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    state = follow_guard.pair_state(db, current_user.id, user.id)
    extra = {"blocked": state.i_blocked}

    if state.their_block is not None:
        # Blocked by them: show this member's request as it looked, and nothing else
        used = follow_guard.asks_used(state, None)
        return {"is_following": False, "status": state.their_block.request_shown,
                "asks_left": _asks_left(used), **extra}

    follow = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.following_id == user.id
    ).first()

    used = follow_guard.asks_used(state, follow)
    if not follow or follow.status == CANCELLED_FOLLOW_STATUS:
        return {"is_following": False, "status": None, "asks_left": _asks_left(used), **extra}

    return {
        "is_following": follow.status == "accepted",
        "status": follow.status,  # 'pending', 'accepted', or 'rejected'
        "asks_left": None if follow.status == "accepted" else _asks_left(used),
        **extra,
    }

@router.get("/{username}/is-following-me")
def check_if_following_me(
    username: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Check if a specific user is following the current user"""
    user = db.query(User).filter(User.username == username).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    follow = db.query(Follow).filter(
        Follow.follower_id == user.id,
        Follow.following_id == current_user.id
    ).first()

    if not follow or follow.status == CANCELLED_FOLLOW_STATUS:
        return {"is_following": False, "status": None}

    return {
        "is_following": follow.status == "accepted",
        "status": follow.status
    }

@router.get("/{username}/followers")
def get_user_followers(
    username: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user, use_cache=False)
):
    """Get list of users following a specific user"""
    user = db.query(User).filter(User.username == username).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    follows = db.query(Follow).filter(
        Follow.following_id == user.id,
        Follow.status == "accepted"
    ).all()

    followers_list = []
    for follow in follows:
        follower = follow.follower

        # Check if current user is following this follower (for mutual follow indicator)
        is_following = False
        if current_user:
            follow_check = db.query(Follow).filter(
                Follow.follower_id == current_user.id,
                Follow.following_id == follower.id
            ).first()
            is_following = follow_check and follow_check.status == "accepted"

        # Check if this follower follows current user back
        follows_you = False
        if current_user:
            follow_check = db.query(Follow).filter(
                Follow.follower_id == follower.id,
                Follow.following_id == current_user.id
            ).first()
            follows_you = follow_check and follow_check.status == "accepted"

        followers_list.append({
            "id": follower.id,
            "username": follower.username,
            "full_name": follower.full_name,
            "avatar_url": follower.avatar_url,
            "is_following": is_following,
            "follows_you": follows_you
        })

    return followers_list

@router.get("/{username}/following")
def get_user_following(
    username: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user, use_cache=False)
):
    """Get list of users a specific user is following"""
    user = db.query(User).filter(User.username == username).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    follows = db.query(Follow).filter(
        Follow.follower_id == user.id,
        Follow.status == "accepted"
    ).all()

    following_list = []
    for follow in follows:
        followed_user = follow.following

        # Check if current user is following this user (for mutual follow indicator)
        is_following = False
        if current_user:
            follow_check = db.query(Follow).filter(
                Follow.follower_id == current_user.id,
                Follow.following_id == followed_user.id
            ).first()
            is_following = follow_check and follow_check.status == "accepted"

        # Check if this user follows current user back
        follows_you = False
        if current_user:
            follow_check = db.query(Follow).filter(
                Follow.follower_id == followed_user.id,
                Follow.following_id == current_user.id
            ).first()
            follows_you = follow_check and follow_check.status == "accepted"

        following_list.append({
            "id": followed_user.id,
            "username": followed_user.username,
            "full_name": followed_user.full_name,
            "avatar_url": followed_user.avatar_url,
            "is_following": is_following,
            "follows_you": follows_you
        })

    return following_list

@router.get("/me/follow-requests")
def get_follow_requests(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get incoming follow requests for the current user: people they muted last, then
    newest first. ask_number is how many times the person has asked (None if unknown)."""
    muted = _muted_requester()
    rows = db.query(Follow, muted).options(joinedload(Follow.follower)).filter(
        Follow.following_id == current_user.id,
        Follow.status == "pending"
    ).order_by(muted, Follow.created_at.desc(), Follow.id.desc()).all()

    numbers = follow_guard.ask_numbers(db, current_user.id, [request.follower_id for request, _ in rows])

    request_list = []
    for request, is_muted in rows:
        requester = request.follower
        request_list.append({
            "request_id": request.id,
            "user_id": requester.id,
            "username": requester.username,
            "full_name": requester.full_name,
            "avatar_url": requester.avatar_url,
            "created_at": request.created_at,
            "muted": bool(is_muted),
            # a pending row with no count yet is the first ask
            "ask_number": None if numbers is None else numbers.get(requester.id, 1),
        })

    return request_list

@router.post("/me/follow-requests/{request_id}/accept")
def accept_follow_request(
    request_id: int,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Accept a follow request"""
    follow = db.query(Follow).filter(
        Follow.id == request_id,
        Follow.following_id == current_user.id,
        Follow.status == "pending"
    ).first()

    if not follow:
        raise HTTPException(status_code=404, detail="Follow request not found")

    follow.status = "accepted"
    follow_guard.forget_asks(db, follow.follower_id, current_user.id)
    db.commit()

    # Send email notification to the follower that their request was accepted
    follower = db.query(User).filter(User.id == follow.follower_id).first()
    if follower and follower.email:
        # Check notification preferences
        should_notify = (
            (follower.email_notifications_enabled is None or follower.email_notifications_enabled) and
            (follower.notify_new_follower is None or follower.notify_new_follower)
        )
        if should_notify:
            followed_name = current_user.display_name or current_user.full_name or current_user.username
            background_tasks.add_task(
                send_new_follower_email,
                to_email=follower.email,
                username=follower.username,
                follower_name=followed_name  # The person they're now following
            )

    return {"message": "Follow request accepted", "status": "accepted"}

@router.post("/me/follow-requests/{request_id}/reject")
def reject_follow_request(
    request_id: int,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Reject a follow request"""
    follow = db.query(Follow).filter(
        Follow.id == request_id,
        Follow.following_id == current_user.id,
        Follow.status == "pending"
    ).first()

    if not follow:
        raise HTTPException(status_code=404, detail="Follow request not found")

    # Option 1: Mark as rejected
    follow.status = "rejected"
    db.commit()

    # Option 2: Delete the request (uncomment if preferred)
    # db.delete(follow)
    # db.commit()

    return {"message": "Follow request rejected", "status": "rejected"}

@router.get("/me/follow-requests/sent")
def get_sent_follow_requests(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get outgoing follow requests (pending requests sent by current user)"""
    requests = db.query(Follow).filter(
        Follow.follower_id == current_user.id,
        Follow.status == "pending"
    ).all()

    request_list = []
    for request in requests:
        requested_user = request.following
        request_list.append({
            "request_id": request.id,
            "user_id": requested_user.id,
            "username": requested_user.username,
            "full_name": requested_user.full_name,
            "avatar_url": requested_user.avatar_url,
            "created_at": request.created_at
        })

    # Requests to people who blocked this member, which still look pending to them
    for block, blocker, asked_at in follow_guard.shown_pending_requests(db, current_user.id):
        request_list.append({
            "request_id": -block.id,  # no follow row; negative so it never equals one
            "user_id": blocker.id,
            "username": blocker.username,
            "full_name": blocker.full_name,
            "avatar_url": blocker.avatar_url,
            "created_at": asked_at or block.created_at
        })

    return request_list

@router.get("/me/follow-requests/count")
def get_follow_request_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get count of pending incoming follow requests, leaving out people the member muted"""
    count = db.query(Follow).filter(
        Follow.following_id == current_user.id,
        Follow.status == "pending",
        ~_muted_requester()
    ).count()

    return {"count": count}


@router.get("/me/notification-counts")
def get_notification_counts(
    activity_since: Optional[datetime] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Get all notification counts for the current user.
    Returns counts for follow requests, tag requests, profile claims and family-tree
    requests (all four make up `total`). Used for showing notification badges in the UI.
    Follow requests from people the member muted are counted apart, in
    `follow_requests_muted`, and are not in `total`.

    With activity_since, also `activity`: the items GET /users/me/activity would list
    that are newer than it, at most 99. It is not part of `total`, which older pages
    read as "requests".
    """
    from ..models.tag_profile import TagProfile

    # Pending incoming follow requests, those from muted people apart (one query)
    muted = _muted_requester()
    follow_request_count, muted_request_count = db.query(
        func.coalesce(func.sum(case((muted, 0), else_=1)), 0),
        func.coalesce(func.sum(case((muted, 1), else_=0)), 0),
    ).filter(
        Follow.following_id == current_user.id,
        Follow.status == "pending"
    ).one()
    follow_request_count, muted_request_count = int(follow_request_count), int(muted_request_count)

    # Count pending tag requests (where I am tagged and need to accept), only on
    # stories I may open, as GET /me/tag-requests lists them
    from .event_tags import visible_tag_requests
    tag_request_count = len(visible_tag_requests(current_user, db))

    # Count pending claims on tag profiles I created
    try:
        from ..models.tag_profile_claim import TagProfileClaim
        profile_claim_count = db.query(TagProfileClaim).join(
            TagProfile, TagProfileClaim.tag_profile_id == TagProfile.id
        ).filter(
            TagProfile.created_by_id == current_user.id,
            TagProfileClaim.status == "pending"
        ).count()
    except Exception:
        # TagProfileClaim table might not exist yet
        profile_claim_count = 0

    # Family-tree requests waiting for me, as GET /relationships/pending lists them
    from sqlalchemy import or_
    from ..models.user_relationship import UserRelationship
    relationship_request_count = db.query(UserRelationship).filter(
        or_(
            UserRelationship.user_a_id == current_user.id,
            UserRelationship.user_b_id == current_user.id
        ),
        UserRelationship.proposed_by_id != current_user.id,
        UserRelationship.status == "pending"
    ).count()

    # Total for the main notification badge
    total = follow_request_count + tag_request_count + profile_claim_count + relationship_request_count

    counts = {
        "total": total,
        "follow_requests": follow_request_count,
        "follow_requests_muted": muted_request_count,
        "tag_requests": tag_request_count,
        "profile_claims": profile_claim_count,
        "relationship_requests": relationship_request_count,
    }
    if activity_since is not None:
        from .activity import activity_count
        counts["activity"] = activity_count(db, current_user, activity_since)
    return counts


@router.put("/me/profile")
def update_profile(
    profile_data: ProfileUpdate,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Update current user's profile"""
    print(f"🔵 PROFILE UPDATE: User {current_user.username} (ID: {current_user.id})")
    print(f"🔵 Incoming data: full_name={profile_data.full_name}, bio={profile_data.bio}, avatar={profile_data.avatar_url}, banner={profile_data.banner_url}")
    print(f"🔵 Current values: full_name={current_user.full_name}, bio={current_user.bio}, avatar={current_user.avatar_url}, banner={current_user.banner_url}")

    # Update only provided fields
    if profile_data.full_name is not None:
        current_user.full_name = profile_data.full_name
        print(f"🔵 Updated full_name to: {profile_data.full_name}")
    if profile_data.bio is not None:
        current_user.bio = profile_data.bio
        print(f"🔵 Updated bio to: {profile_data.bio}")
    if profile_data.avatar_url is not None:
        current_user.avatar_url = profile_data.avatar_url
        print(f"🔵 Updated avatar_url to: {profile_data.avatar_url}")
    if profile_data.banner_url is not None:
        current_user.banner_url = profile_data.banner_url
        print(f"🔵 Updated banner_url to: {profile_data.banner_url}")
    if profile_data.theme_preference is not None:
        current_user.theme_preference = profile_data.theme_preference
        print(f"🔵 Updated theme_preference to: {profile_data.theme_preference}")

    db.commit()
    print(f"🟢 Committed to database")

    db.refresh(current_user)
    print(f"🟢 After refresh: full_name={current_user.full_name}, bio={current_user.bio}, avatar={current_user.avatar_url}, banner={current_user.banner_url}")

    return {
        "id": current_user.id,
        "username": current_user.username,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "bio": current_user.bio,
        "avatar_url": current_user.avatar_url,
        "banner_url": current_user.banner_url,
        "theme_preference": current_user.theme_preference,
        "created_at": current_user.created_at,
        # As GET /users/me has them, so a page that keeps this answer keeps the birthday
        **birthday_fields(db.get(MemberDetails, current_user.id)),
    }


@router.get("/me/notification-preferences")
def get_notification_preferences(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get current user's email notification preferences"""
    return {
        "email_notifications_enabled": current_user.email_notifications_enabled if current_user.email_notifications_enabled is not None else True,
        "notify_new_follower": current_user.notify_new_follower if current_user.notify_new_follower is not None else True,
        "notify_new_comment": current_user.notify_new_comment if current_user.notify_new_comment is not None else True,
        "notify_trial_reminder": current_user.notify_trial_reminder if current_user.notify_trial_reminder is not None else True,
        "notify_event_shared": current_user.notify_event_shared if current_user.notify_event_shared is not None else True,
        "notify_new_event_from_followed": current_user.notify_new_event_from_followed if current_user.notify_new_event_from_followed is not None else True,
        "notify_invitee_new_event": current_user.notify_invitee_new_event if current_user.notify_invitee_new_event is not None else True,
        "notify_tag_request": current_user.notify_tag_request if current_user.notify_tag_request is not None else True
    }


@router.put("/me/notification-preferences")
def update_notification_preferences(
    preferences: NotificationPreferencesUpdate,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Update current user's email notification preferences"""
    if preferences.email_notifications_enabled is not None:
        current_user.email_notifications_enabled = preferences.email_notifications_enabled
    if preferences.notify_new_follower is not None:
        current_user.notify_new_follower = preferences.notify_new_follower
    if preferences.notify_new_comment is not None:
        current_user.notify_new_comment = preferences.notify_new_comment
    if preferences.notify_trial_reminder is not None:
        current_user.notify_trial_reminder = preferences.notify_trial_reminder
    if preferences.notify_event_shared is not None:
        current_user.notify_event_shared = preferences.notify_event_shared
    if preferences.notify_new_event_from_followed is not None:
        current_user.notify_new_event_from_followed = preferences.notify_new_event_from_followed
    if preferences.notify_invitee_new_event is not None:
        current_user.notify_invitee_new_event = preferences.notify_invitee_new_event
    if preferences.notify_tag_request is not None:
        current_user.notify_tag_request = preferences.notify_tag_request

    db.commit()
    db.refresh(current_user)

    return {
        "email_notifications_enabled": current_user.email_notifications_enabled,
        "notify_new_follower": current_user.notify_new_follower,
        "notify_new_comment": current_user.notify_new_comment,
        "notify_trial_reminder": current_user.notify_trial_reminder,
        "notify_event_shared": current_user.notify_event_shared,
        "notify_new_event_from_followed": current_user.notify_new_event_from_followed,
        "notify_invitee_new_event": current_user.notify_invitee_new_event,
        "notify_tag_request": current_user.notify_tag_request
    }


@router.get("/me/viewer-status")
def get_viewer_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Get current user's invited viewer status.
    Used by frontend to show appropriate UI for restricted users.
    """
    from ..utils.viewer_access import get_viewer_status as get_status
    return get_status(current_user, db)


@router.get("/me/inviters")
def get_my_inviters(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Get list of users who invited the current user.
    Only relevant for invited viewers.
    """
    from ..models.invited_viewer import InvitedViewer

    if not current_user.is_invited_viewer:
        return {"inviters": [], "count": 0}

    invitations = db.query(InvitedViewer).filter(
        InvitedViewer.resulting_user_id == current_user.id
    ).all()

    inviters = []
    for inv in invitations:
        inviter = db.query(User).filter(User.id == inv.inviter_id).first()
        if inviter:
            inviters.append({
                "id": inviter.id,
                "username": inviter.username,
                "display_name": inviter.display_name,
                "avatar_url": inviter.avatar_url
            })

    return {"inviters": inviters, "count": len(inviters)}


@router.get("/{username}/events")
def get_user_events(
    username: str,
    db: Session = Depends(get_db),
    skip: int = 0,
    limit: int = 100,
    current_user: Optional[User] = Depends(get_current_user_optional)
):
    """Get a user's published events by username (only those the viewer may see)"""
    from ..models.event import Event
    from ..schemas.event import EventResponse
    from ..utils.privacy import filter_events_by_privacy
    from sqlalchemy.orm import selectinload

    # Get the user
    user = db.query(User).filter(User.username == username).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Get their published events, ordered by start_date (most recent first),
    # limited to the events this viewer is allowed to see
    query = db.query(Event).options(
        selectinload(Event.author)
    ).filter(
        Event.author_id == user.id,
        Event.is_published == True,
        Event.is_deleted == False
    )
    query = filter_events_by_privacy(query, current_user, db)
    events = query.order_by(Event.start_date.desc()).offset(skip).limit(limit).all()

    # Build response. All by one author, so a viewer who sees one public story's
    # exact places sees them all; strangers get rounded ones.
    from ..utils.privacy import rough, rough_places_in_html, sees_exact_places
    public = next((e for e in events if (e.privacy_level or "public") == "public"), None)
    knows_author = public is None or sees_exact_places(public, current_user, db)
    response = []
    for event in events:
        exact = knows_author or (event.privacy_level or "public") != "public"
        event_dict = {
            "id": event.id,
            "title": event.title,
            "summary": event.summary,
            "description": event.description if exact else rough_places_in_html(event.description),
            "start_date": event.start_date,
            "end_date": event.end_date,
            "location_name": event.location_name,
            "latitude": event.latitude if exact else rough(event.latitude),
            "longitude": event.longitude if exact else rough(event.longitude),
            "cover_image_url": event.cover_image_url,
            "has_multiple_locations": event.has_multiple_locations,
            "author_id": event.author_id,
            "author_username": event.author.username,
            "author_full_name": event.author.full_name,
            "view_count": event.view_count,
            "is_published": event.is_published,
            "privacy_level": event.privacy_level or "public",
            "created_at": event.created_at,
            "updated_at": event.updated_at,
            "like_count": 0,
            "comment_count": 0,
            "content_blocks": [],
            "locations": []
        }
        response.append(EventResponse.model_validate(event_dict))

    return response


# ============== MUTE ENDPOINTS ==============

@router.get("/me/muted")
def get_muted_users(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get list of users the current user has muted"""
    mutes = db.query(UserMute).filter(
        UserMute.muter_id == current_user.id
    ).all()

    muted_list = []
    for mute in mutes:
        user = mute.muted_user
        muted_list.append({
            "id": user.id,
            "username": user.username,
            "full_name": user.full_name,
            "avatar_url": user.avatar_url,
            "muted_at": mute.created_at
        })

    return muted_list


@router.post("/{user_id}/mute")
def mute_user(
    user_id: int,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Mute a user - their events won't appear in your feed"""
    # Check if user exists
    user_to_mute = db.query(User).filter(User.id == user_id).first()
    if not user_to_mute:
        raise HTTPException(status_code=404, detail="User not found")

    # Can't mute yourself
    if user_to_mute.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot mute yourself")

    # Check if already muted
    existing_mute = db.query(UserMute).filter(
        UserMute.muter_id == current_user.id,
        UserMute.muted_user_id == user_to_mute.id
    ).first()

    if existing_mute:
        return {"message": "User already muted", "muted": True}

    # Create mute
    try:
        mute = UserMute(
            muter_id=current_user.id,
            muted_user_id=user_to_mute.id
        )
        db.add(mute)
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[MUTE ERROR] Failed to mute user {user_id} for user {current_user.id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to mute user: {str(e)}")

    return {"message": f"Muted {user_to_mute.username}", "muted": True}


@router.delete("/{user_id}/mute")
def unmute_user(
    user_id: int,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Unmute a user - their events will appear in your feed again"""
    mute = db.query(UserMute).filter(
        UserMute.muter_id == current_user.id,
        UserMute.muted_user_id == user_id
    ).first()

    if not mute:
        return {"message": "User not muted", "muted": False}

    db.delete(mute)
    db.commit()

    return {"message": "User unmuted", "muted": False}


# ============== BLOCK ENDPOINTS ==============
# Blocking someone stops them following you or asking to. They are never told: their own
# request keeps looking as it did (user_blocks.request_shown).

def _block_user(db: Session, blocker: User, blocked: User) -> None:
    """Everything a block does, in the caller's transaction. Raises TablesMissing."""
    from sqlalchemy import and_, or_
    from ..models.custom_group import CustomGroup, CustomGroupMember
    from ..models.event_tag import EventTag
    from ..models.user_relationship import UserRelationship

    if follow_guard.find_block(db, blocker.id, blocked.id) is not None:
        return

    their_follow = db.query(Follow).filter(
        Follow.follower_id == blocked.id, Follow.following_id == blocker.id).first()
    shown = their_follow.status if their_follow and their_follow.status in (
        follow_guard.SHOWN_PENDING, follow_guard.SHOWN_REJECTED) else None
    follow_guard.add_block(db, blocker.id, blocked.id, shown)
    if their_follow is not None and their_follow.status != "accepted":
        # their asks so far still count once the follow row is gone
        follow_guard.keep_asks(db, blocked.id, blocker.id, 1)

    def pair(a, b):
        return or_(and_(a == blocker.id, b == blocked.id), and_(a == blocked.id, b == blocker.id))

    db.query(Follow).filter(pair(Follow.follower_id, Follow.following_id)).delete(synchronize_session=False)

    if not _has_muted(db, blocker.id, blocked.id):
        db.add(UserMute(muter_id=blocker.id, muted_user_id=blocked.id))

    # each leaves the custom groups the other owns
    for owner, member in ((blocker, blocked), (blocked, blocker)):
        owned = db.query(CustomGroup.id).filter(CustomGroup.owner_id == owner.id)
        db.query(CustomGroupMember).filter(
            CustomGroupMember.user_id == member.id, CustomGroupMember.group_id.in_(owned),
        ).delete(synchronize_session=False)

    # pending tags and family-tree requests between them; accepted ones stay
    db.query(EventTag).filter(
        EventTag.status == "pending", pair(EventTag.tagged_by_id, EventTag.tagged_user_id),
    ).delete(synchronize_session=False)
    db.query(UserRelationship).filter(
        UserRelationship.status == "pending",
        pair(UserRelationship.user_a_id, UserRelationship.user_b_id),
    ).delete(synchronize_session=False)


@router.get("/me/blocked")
def get_blocked_users(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """People the current user has blocked, newest first"""
    return [{
        "id": user.id,
        "username": user.username,
        "full_name": user.full_name,
        "avatar_url": user.avatar_url,
        "blocked_at": block.created_at,
    } for block, user in follow_guard.blocked_people(db, current_user.id)]


@router.post("/{user_id}/block")
def block_user(
    user_id: int,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Block a user: they can't follow you or ask to, you stop following each other, and
    they are muted. Blocking again changes nothing."""
    user_to_block = db.query(User).filter(User.id == user_id).first()
    if not user_to_block:
        raise HTTPException(status_code=404, detail="User not found")
    if user_to_block.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot block yourself")

    try:
        _block_user(db, current_user, user_to_block)
        db.commit()
    except follow_guard.TablesMissing:
        db.rollback()
        raise HTTPException(status_code=503, detail=BLOCKING_NOT_READY)

    return {"blocked": True, "muted": True, "message": f"Blocked {user_to_block.username}"}


@router.delete("/{user_id}/block")
def unblock_user(
    user_id: int,
    current_user: User = Depends(require_not_demo),
    db: Session = Depends(get_db)
):
    """Unblock a user: they may ask to follow again. Nothing else comes back; the mute stays."""
    try:
        follow_guard.remove_block(db, current_user.id, user_id)
        db.commit()
    except follow_guard.TablesMissing:
        db.rollback()
        raise HTTPException(status_code=503, detail=BLOCKING_NOT_READY)

    return {"blocked": False, "message": "User unblocked"}
