import uuid
import secrets
import os
from datetime import datetime, timedelta
from typing import Optional

import jwt

from fastapi import (
    FastAPI,
    WebSocket,
    WebSocketDisconnect,
    HTTPException,
    Depends,
    Header,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from sqlalchemy.orm import Session
from sqlalchemy import text

from pydantic import BaseModel, EmailStr
from pwdlib import PasswordHash

from database import engine, Base, get_db
from models import Meeting, Participant, User


# ==================================================
# DATABASE INITIALIZATION
# ==================================================

Base.metadata.create_all(bind=engine)

# Add columns to older databases if required
with engine.connect() as connection:

    try:
        connection.execute(
            text("ALTER TABLE meetings ADD COLUMN host_token VARCHAR")
        )
        connection.commit()
    except Exception:
        pass

    try:
        connection.execute(
            text(
                "ALTER TABLE meetings ADD COLUMN owner_id INTEGER REFERENCES users(id)"
            )
        )
        connection.commit()
    except Exception:
        pass


# ==================================================
# FASTAPI APP
# ==================================================

app = FastAPI(title="MeetSpace API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==================================================
# AUTHENTICATION CONFIGURATION
# ==================================================

SECRET_KEY = os.getenv(
    "JWT_SECRET_KEY",
    "meetspace-development-secret-change-this"
)

ALGORITHM = "HS256"

ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24

password_hasher = PasswordHash.recommended()

security = HTTPBearer()


# ==================================================
# AUTHENTICATION REQUEST MODELS
# ==================================================

class RegisterRequest(BaseModel):
    full_name: str
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


# ==================================================
# AUTHENTICATION HELPER FUNCTIONS
# ==================================================

def hash_password(password: str):
    return password_hasher.hash(password)


def verify_password(password: str, hashed_password: str):
    return password_hasher.verify(password, hashed_password)


def create_access_token(user_id: int):

    expire = datetime.utcnow() + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    payload = {
        "sub": str(user_id),
        "exp": expire,
    }

    return jwt.encode(
        payload,
        SECRET_KEY,
        algorithm=ALGORITHM,
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
):

    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
        )

        user_id = int(payload.get("sub"))

    except (jwt.InvalidTokenError, TypeError, ValueError):

        raise HTTPException(
            status_code=401,
            detail="Invalid or expired login token.",
        )

    user = db.query(User).filter(
        User.id == user_id
    ).first()

    if not user:

        raise HTTPException(
            status_code=401,
            detail="User not found.",
        )

    return user


# ==================================================
# USER REGISTRATION
# ==================================================

@app.post("/auth/register")
def register_user(
    payload: RegisterRequest,
    db: Session = Depends(get_db),
):

    if len(payload.password) < 8:

        raise HTTPException(
            status_code=400,
            detail="Password must contain at least 8 characters.",
        )

    if len(payload.full_name.strip()) < 2:

        raise HTTPException(
            status_code=400,
            detail="Please enter a valid full name.",
        )

    email = payload.email.lower().strip()

    existing_user = db.query(User).filter(
        User.email == email
    ).first()

    if existing_user:

        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "message": "Account created successfully!",
        "user": {
            "id": user.id,
            "full_name": user.full_name,
            "email": user.email,
        },
    }


# ==================================================
# USER LOGIN
# ==================================================

@app.post("/auth/login")
def login_user(
    payload: LoginRequest,
    db: Session = Depends(get_db),
):

    email = payload.email.lower().strip()

    user = db.query(User).filter(
        User.email == email
    ).first()

    if not user or not verify_password(
        payload.password,
        user.password_hash,
    ):

        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password.",
        )

    access_token = create_access_token(user.id)

    return {
        "message": "Login successful!",
        "access_token": access_token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "full_name": user.full_name,
            "email": user.email,
        },
    }


# ==================================================
# GET CURRENT LOGGED-IN USER
# ==================================================

@app.get("/auth/me")
def get_me(
    current_user: User = Depends(get_current_user),
):

    return {
        "id": current_user.id,
        "full_name": current_user.full_name,
        "email": current_user.email,
    }


# ==================================================
# CONNECTION MANAGER
# ==================================================

class ConnectionManager:

    def __init__(self):
        self.rooms = {}
        self.peer_info = {}

    async def connect(self, meeting_id, peer_id, websocket):

        if meeting_id not in self.rooms:
            self.rooms[meeting_id] = {}

        self.rooms[meeting_id][peer_id] = websocket

    def get_peers(self, meeting_id):

        return list(self.rooms.get(meeting_id, {}).keys())

    async def send_to(self, meeting_id, peer_id, message):

        websocket = self.rooms.get(meeting_id, {}).get(peer_id)

        if websocket:

            try:
                await websocket.send_json(message)

            except Exception as error:
                print("Send error:", error)

    async def broadcast(self, meeting_id, message, exclude=None):

        room = self.rooms.get(meeting_id, {})

        for peer_id, websocket in list(room.items()):

            if peer_id == exclude:
                continue

            try:
                await websocket.send_json(message)

            except Exception as error:
                print("Broadcast error:", error)

    async def disconnect(self, meeting_id, peer_id):

        room = self.rooms.get(meeting_id, {})

        if peer_id not in room:
            return

        room.pop(peer_id, None)

        self.peer_info.pop((meeting_id, peer_id), None)

        if not room:

            self.rooms.pop(meeting_id, None)

        else:

            await self.broadcast(
                meeting_id,
                {
                    "type": "peer-left",
                    "peerId": peer_id,
                },
            )

    async def end_room(self, meeting_id):

        room = self.rooms.get(meeting_id, {})

        # Notify everyone
        for websocket in list(room.values()):

            try:
                await websocket.send_json({
                    "type": "meeting-ended"
                })

            except Exception:
                pass

        # Remove room information
        self.rooms.pop(meeting_id, None)

        for key in list(self.peer_info.keys()):

            if key[0] == meeting_id:
                self.peer_info.pop(key, None)

        # Close all connections
        for websocket in list(room.values()):

            try:
                await websocket.close(
                    code=1000,
                    reason="Meeting ended by host",
                )

            except Exception:
                pass


manager = ConnectionManager()


# ==================================================
# HELPER FUNCTIONS
# ==================================================

def get_meeting(db: Session, meeting_id: str):

    meeting = db.query(Meeting).filter(
        Meeting.meeting_id == meeting_id
    ).first()

    if not meeting:

        raise HTTPException(
            status_code=404,
            detail="Meeting not found",
        )

    return meeting


def verify_host(meeting, host_token):

    if (
        not host_token
        or not meeting.host_token
        or not secrets.compare_digest(
            str(host_token),
            str(meeting.host_token),
        )
    ):

        raise HTTPException(
            status_code=403,
            detail="Only the host can perform this action.",
        )


def meeting_to_dict(meeting):

    return {
        "meeting_id": meeting.meeting_id,
        "title": meeting.title,
        "description": meeting.description,
        "host_name": meeting.host_name,
        "invite_link": meeting.invite_link,
        "scheduled_time": (
            meeting.scheduled_time.isoformat()
            if meeting.scheduled_time else None
        ),
        "duration": meeting.duration,
        "is_active": meeting.is_active,
        "created_at": (
            meeting.created_at.isoformat()
            if meeting.created_at else None
        ),
    }


# ==================================================
# CREATE MEETING
# ==================================================

@app.post("/meetings")
def create_meeting(
    payload: dict,
    db: Session = Depends(get_db),
):

    meeting_id = uuid.uuid4().hex[:12].upper()

    host_token = secrets.token_urlsafe(32)

    scheduled_time = payload.get("scheduled_time")

    if scheduled_time:

        try:

            scheduled_time = datetime.fromisoformat(
                scheduled_time.replace("Z", "+00:00")
            )

        except (ValueError, AttributeError):

            raise HTTPException(
                status_code=400,
                detail="Invalid scheduled meeting date.",
            )

    meeting = Meeting(
        meeting_id=meeting_id,
        title=payload.get("title") or "Instant Meeting",
        description=payload.get("description", ""),
        host_name=payload.get("host_name") or "Host",
        invite_link=f"http://localhost:3000/meeting/{meeting_id}",
        scheduled_time=scheduled_time,
        duration=payload.get("duration", 40),
        is_active=True,
        host_token=host_token,
    )

    db.add(meeting)
    db.commit()
    db.refresh(meeting)

    # Add host as first participant
    host = Participant(
        display_name=meeting.host_name,
        meeting_id=meeting.id,
        is_host=True,
    )

    db.add(host)
    db.commit()
    db.refresh(host)

    return {
        **meeting_to_dict(meeting),
        "participant_id": host.id,
        "host_token": host_token,
    }


# ==================================================
# JOIN MEETING
# ==================================================

@app.post("/meetings/join")
def join_meeting(
    payload: dict,
    db: Session = Depends(get_db),
):

    meeting_id = payload.get("meeting_id")

    display_name = payload.get("display_name") or "Participant"

    if not meeting_id:

        raise HTTPException(
            status_code=400,
            detail="Meeting ID is required.",
        )

    meeting = get_meeting(db, meeting_id)

    if not meeting.is_active:

        raise HTTPException(
            status_code=400,
            detail="This meeting has already ended.",
        )

    participant = Participant(
        display_name=display_name,
        meeting_id=meeting.id,
        is_host=False,
    )

    db.add(participant)
    db.commit()
    db.refresh(participant)

    return {
        "message": "Joined successfully",
        "meeting_id": meeting.meeting_id,
        "participant_id": participant.id,
    }


# ==================================================
# UPCOMING MEETINGS
# ==================================================

@app.get("/meetings/upcoming")
def upcoming_meetings(db: Session = Depends(get_db)):

    meetings = db.query(Meeting).filter(
        Meeting.is_active == True
    ).order_by(
        Meeting.created_at.desc()
    ).all()

    return [meeting_to_dict(m) for m in meetings]


# ==================================================
# MEETING HISTORY
# ==================================================

@app.get("/meetings/history")
def meeting_history(db: Session = Depends(get_db)):

    meetings = db.query(Meeting).filter(
        Meeting.is_active == False
    ).order_by(
        Meeting.created_at.desc()
    ).all()

    return [meeting_to_dict(m) for m in meetings]


# ==================================================
# GET MEETING DETAILS
# ==================================================

@app.get("/meetings/{meeting_id}")
def get_meeting_details(
    meeting_id: str,
    db: Session = Depends(get_db),
):

    meeting = get_meeting(db, meeting_id)

    return meeting_to_dict(meeting)


# ==================================================
# GET PARTICIPANTS
# ==================================================

@app.get("/meetings/{meeting_id}/participants")
def get_participants(
    meeting_id: str,
    db: Session = Depends(get_db),
):

    meeting = get_meeting(db, meeting_id)

    participants = db.query(Participant).filter(
        Participant.meeting_id == meeting.id
    ).all()

    return [
        {
            "id": p.id,
            "display_name": p.display_name,
            "is_host": p.is_host,
            "joined_at": (
                p.joined_at.isoformat()
                if p.joined_at else None
            ),
        }
        for p in participants
    ]


# ==================================================
# END MEETING - HTTP
# ==================================================

@app.put("/meetings/{meeting_id}/end")
async def end_meeting(
    meeting_id: str,
    x_host_token: Optional[str] = Header(
        default=None,
        alias="x-host-token",
    ),
    db: Session = Depends(get_db),
):

    meeting = get_meeting(db, meeting_id)

    verify_host(meeting, x_host_token)

    if not meeting.is_active:

        return {
            "message": "Meeting has already ended."
        }

    meeting.is_active = False

    db.commit()

    await manager.end_room(meeting_id)

    return {
        "message": "Meeting ended successfully for everyone.",
        "meeting_id": meeting_id,
        "is_active": False,
    }


# ==================================================
# WEBSOCKET SIGNALING
# ==================================================

@app.websocket("/ws/{meeting_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    meeting_id: str,
):

    await websocket.accept()

    db = next(get_db())

    peer_id = None

    joined = False

    try:

        meeting = db.query(Meeting).filter(
            Meeting.meeting_id == meeting_id
        ).first()

        if not meeting or not meeting.is_active:

            await websocket.send_json({
                "type": "meeting-ended",
            })

            await websocket.close()

            return

        while True:

            data = await websocket.receive_json()

            event_type = data.get("type")

            # --------------------------------------
            # JOIN
            # --------------------------------------

            if event_type == "join":

                if joined:
                    continue

                peer_id = data.get("peerId")

                participant_id = data.get("participantId")

                host_token = data.get("hostToken")

                if not peer_id:

                    await websocket.send_json({
                        "type": "error",
                        "message": "Peer ID is required.",
                    })

                    continue

                participant = None

                if participant_id is not None:

                    participant = db.query(Participant).filter(
                        Participant.id == participant_id,
                        Participant.meeting_id == meeting.id,
                    ).first()

                if not participant:

                    await websocket.send_json({
                        "type": "error",
                        "message": "Invalid participant.",
                    })

                    await websocket.close()

                    return

                is_host = bool(participant.is_host)

                if is_host:

                    if (
                        not host_token
                        or not meeting.host_token
                        or not secrets.compare_digest(
                            str(host_token),
                            str(meeting.host_token),
                        )
                    ):

                        await websocket.send_json({
                            "type": "error",
                            "message": "Invalid host authentication.",
                        })

                        await websocket.close()

                        return

                elif host_token:

                    await websocket.send_json({
                        "type": "error",
                        "message": "Invalid host authentication.",
                    })

                    await websocket.close()

                    return

                existing_peers = manager.get_peers(meeting_id)

                peer_details = [
                    {
                        "peerId": existing_id,
                        "participantId": manager.peer_info.get(
                            (meeting_id, existing_id), {}
                        ).get("participant_id"),
                        "displayName": manager.peer_info.get(
                            (meeting_id, existing_id), {}
                        ).get("display_name", "Participant"),
                        "isHost": manager.peer_info.get(
                            (meeting_id, existing_id), {}
                        ).get("is_host", False),
                    }
                    for existing_id in existing_peers
                ]

                await manager.connect(
                    meeting_id,
                    peer_id,
                    websocket,
                )

                manager.peer_info[(meeting_id, peer_id)] = {
                    "participant_id": participant.id,
                    "display_name": participant.display_name,
                    "is_host": is_host,
                }

                joined = True

                await websocket.send_json({
                    "type": "existing-peers",
                    "peers": existing_peers,
                    "peerDetails": peer_details,
                    "participantId": participant.id,
                    "displayName": participant.display_name,
                    "isHost": is_host,
                })

                await manager.broadcast(
                    meeting_id,
                    {
                        "type": "peer-joined",
                        "peerId": peer_id,
                        "participantId": participant.id,
                        "displayName": participant.display_name,
                        "isHost": is_host,
                    },
                    exclude=peer_id,
                )

            # --------------------------------------
            # SIGNALING
            # --------------------------------------

            elif event_type == "signal":

                if not joined:
                    continue

                target = data.get("target") or data.get("to")

                if not target:
                    continue

                await manager.send_to(
                    meeting_id,
                    target,
                    {
                        "type": "signal",
                        "from": peer_id,
                        "signal": data.get("signal"),
                    },
                )

            # --------------------------------------
            # CHAT MESSAGE
            # --------------------------------------

            elif event_type == "chat-message":

                if not joined:
                    continue

                message = str(data.get("message", "")).strip()

                if not message:
                    continue

                message = message[:1000]

                info = manager.peer_info.get(
                    (meeting_id, peer_id), {}
                )

                await manager.broadcast(
                    meeting_id,
                    {
                        "type": "chat-message",
                        "senderId": peer_id,
                        "sender": info.get(
                            "display_name", "Participant"
                        ),
                        "message": message,
                        "timestamp": datetime.utcnow().isoformat(),
                    },
                )

            # --------------------------------------
            # MUTE ALL - HOST ONLY
            # --------------------------------------

            elif event_type == "mute-all":

                if not joined:
                    continue

                info = manager.peer_info.get(
                    (meeting_id, peer_id), {}
                )

                if not info.get("is_host"):

                    await websocket.send_json({
                        "type": "error",
                        "message": "Only the host can mute everyone.",
                    })

                    continue

                await manager.broadcast(
                    meeting_id,
                    {
                        "type": "mute-all",
                    },
                    exclude=peer_id,
                )

            # --------------------------------------
            # REMOVE PARTICIPANT - HOST ONLY
            # --------------------------------------

            elif event_type == "remove-participant":

                if not joined:
                    continue

                info = manager.peer_info.get(
                    (meeting_id, peer_id), {}
                )

                if not info.get("is_host"):

                    await websocket.send_json({
                        "type": "error",
                        "message": "Only the host can remove participants.",
                    })

                    continue

                target_peer = (
                    data.get("peerId")
                    or data.get("target")
                )

                if not target_peer or target_peer == peer_id:
                    continue

                target_info = manager.peer_info.get(
                    (meeting_id, target_peer), {}
                )

                if not target_info or target_info.get("is_host"):
                    continue

                target_participant_id = target_info.get(
                    "participant_id"
                )

                target_socket = manager.rooms.get(
                    meeting_id, {}
                ).get(target_peer)

                await manager.send_to(
                    meeting_id,
                    target_peer,
                    {
                        "type": "removed",
                        "message": "You were removed by the host.",
                    },
                )

                # Delete participant from database
                if target_participant_id:

                    target_participant = db.query(
                        Participant
                    ).filter(
                        Participant.id == target_participant_id,
                        Participant.meeting_id == meeting.id,
                    ).first()

                    if target_participant:

                        db.delete(target_participant)

                        db.commit()

                await manager.disconnect(
                    meeting_id,
                    target_peer,
                )

                if target_socket:

                    try:

                        await target_socket.close(
                            code=1000,
                            reason="Removed by host",
                        )

                    except Exception:
                        pass

                await websocket.send_json({
                    "type": "participant-removed",
                    "participantId": target_participant_id,
                })

            # --------------------------------------
            # END MEETING - HOST ONLY
            # --------------------------------------

            elif event_type == "end-meeting":

                if not joined:
                    continue

                info = manager.peer_info.get(
                    (meeting_id, peer_id), {}
                )

                if not info.get("is_host"):

                    await websocket.send_json({
                        "type": "error",
                        "message": "Only the host can end the meeting.",
                    })

                    continue

                meeting.is_active = False

                db.commit()

                await manager.end_room(meeting_id)

                break

    except WebSocketDisconnect:
        pass

    except Exception as error:
        print("WebSocket error:", error)

    finally:

        if joined and peer_id:

            await manager.disconnect(
                meeting_id,
                peer_id,
            )

        db.close()


# ==================================================
# ROOT
# ==================================================

@app.get("/")
def root():

    return {
        "message": "MeetSpace API is running!",
        "status": "OK",
    }