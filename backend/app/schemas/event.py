from pydantic import BaseModel, Field, field_validator, model_validator
from datetime import datetime
from typing import Optional, List
from .event_location import EventLocation
from .event_image import EventImageResponse

class ContentBlockBase(BaseModel):
    content_type: str  # 'text', 'image', 'video'
    content: str
    order_index: int = 0

class ContentBlockCreate(ContentBlockBase):
    pass

class ContentBlockResponse(ContentBlockBase):
    id: int
    event_id: int
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class GPSLocation(BaseModel):
    latitude: float
    longitude: float
    timestamp: Optional[str] = None
    image_url: Optional[str] = None

class EventBase(BaseModel):
    title: str
    short_title: Optional[str] = None
    summary: Optional[str] = None
    description: Optional[str] = None
    start_date: datetime
    end_date: Optional[datetime] = None
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    cover_image_url: Optional[str] = None
    has_multiple_locations: bool = False
    privacy_level: str = "public"  # 'public', 'followers', 'close_family', 'custom_group', 'private'
    category: Optional[str] = None
    category_2: Optional[str] = None  # Secondary category (optional)
    custom_group_id: Optional[int] = None

class PhotoMeta(BaseModel):
    """What the browser read from one photo of the story, or wrote about it.

    Sent with the story because photos are resized before upload, which drops
    their EXIF. A value that makes no sense is dropped, never refused: a bad
    date in one photo must not stop the story from saving.
    """
    image_url: str = Field(max_length=2048)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    timestamp: Optional[datetime] = None
    width: Optional[int] = None
    height: Optional[int] = None
    caption: Optional[str] = None

    @field_validator("latitude", "longitude", mode="before")
    @classmethod
    def _number(cls, v):
        try:
            n = float(v)
        except (TypeError, ValueError):
            return None
        return n if n == n and abs(n) <= 180 else None

    @field_validator("timestamp", mode="before")
    @classmethod
    def _moment(cls, v):
        try:
            d = datetime.fromisoformat(str(v).replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError:
            return None
        return d if 1826 <= d.year <= datetime.utcnow().year + 1 else None

    @field_validator("width", "height", mode="before")
    @classmethod
    def _pixels(cls, v):
        return v if isinstance(v, int) and 0 < v <= 100000 else None

    @field_validator("caption", mode="before")
    @classmethod
    def _words(cls, v):
        return (v.strip()[:500] or None) if isinstance(v, str) else None

    @model_validator(mode="after")
    def _a_real_place(self):
        lat, lng = self.latitude, self.longitude
        if lat is None or lng is None or abs(lat) > 90 or (lat == 0 and lng == 0):
            self.latitude = self.longitude = None
        return self


class EventCreate(EventBase):
    gps_locations: Optional[List[GPSLocation]] = []
    media: List[PhotoMeta] = Field(default_factory=list, max_length=500)

class EventUpdate(BaseModel):
    title: Optional[str] = None
    short_title: Optional[str] = None
    summary: Optional[str] = None
    description: Optional[str] = None
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    cover_image_url: Optional[str] = None
    has_multiple_locations: Optional[bool] = None
    is_published: Optional[bool] = None
    privacy_level: Optional[str] = None
    category: Optional[str] = None
    category_2: Optional[str] = None
    custom_group_id: Optional[int] = None
    gps_locations: Optional[List[GPSLocation]] = []

class EventResponse(EventBase):
    id: int
    slug: Optional[str] = None
    author_id: int
    author_username: str
    author_full_name: Optional[str]
    view_count: int
    like_count: int
    comment_count: int
    is_published: bool
    privacy_level: str
    category: Optional[str] = None
    category_2: Optional[str] = None
    custom_group_id: Optional[int] = None
    share_enabled: bool = False
    share_expires_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    content_blocks: List[ContentBlockResponse] = []
    locations: List[EventLocation] = []
    event_images: List[EventImageResponse] = []  # Include images with captions

    class Config:
        from_attributes = True

class ShareLinkCreate(BaseModel):
    expires_in_days: int  # 1-5 days

class ShareLinkResponse(BaseModel):
    share_token: str
    share_url: str
    expires_at: datetime
    view_count: int
    shared_on: Optional[datetime] = None