from sqlalchemy import (
    Column,
    Integer,
    String,
    DateTime,
    ForeignKey,
    Boolean
)
from sqlalchemy.orm import relationship
from database import Base
from datetime import datetime


# ==================================================
# USER MODEL
# ==================================================

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)

    full_name = Column(String, nullable=False)

    email = Column(
        String,
        unique=True,
        index=True,
        nullable=False
    )

    password_hash = Column(String, nullable=False)

    created_at = Column(
        DateTime,
        default=datetime.utcnow
    )


# ==================================================
# MEETING MODEL
# ==================================================

class Meeting(Base):
    __tablename__ = "meetings"

    id = Column(Integer, primary_key=True, index=True)

    meeting_id = Column(
        String,
        unique=True,
        index=True,
        nullable=False
    )

    title = Column(String, nullable=False)

    description = Column(String, nullable=True)

    host_name = Column(String, nullable=False)

    invite_link = Column(String, unique=True, nullable=False)

    scheduled_time = Column(DateTime, nullable=True)

    duration = Column(Integer, default=40)

    is_active = Column(Boolean, default=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    host_token = Column(String, nullable=True)

    # User who created the meeting
    owner_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=True
    )

    participants = relationship(
        "Participant",
        back_populates="meeting",
        cascade="all, delete-orphan"
    )


# ==================================================
# PARTICIPANT MODEL
# ==================================================

class Participant(Base):
    __tablename__ = "participants"

    id = Column(Integer, primary_key=True, index=True)

    display_name = Column(String, nullable=False)

    meeting_id = Column(
        Integer,
        ForeignKey("meetings.id"),
        nullable=False
    )

    joined_at = Column(DateTime, default=datetime.utcnow)

    is_host = Column(Boolean, default=False)

    meeting = relationship(
        "Meeting",
        back_populates="participants"
    )