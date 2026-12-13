from pydantic import BaseModel
from datetime import datetime
from typing import Optional


class MeetingCreate(BaseModel):
    title: str
    description: Optional[str] = None
    host_name: str
    scheduled_time: Optional[datetime] = None
    duration: int = 40


class MeetingJoin(BaseModel):
    meeting_id: str
    display_name: str


class MeetingResponse(BaseModel):
    meeting_id: str
    title: str
    description: Optional[str] = None
    host_name: str
    invite_link: str
    scheduled_time: Optional[datetime] = None
    duration: int
    is_active: bool

    class Config:
        from_attributes = True