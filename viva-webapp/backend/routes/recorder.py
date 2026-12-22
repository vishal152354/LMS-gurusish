"""Music recorder: a standalone singing recording with a face check.

Web version of the offline recorder. The browser shows the camera and records the
microphone; it sends a small camera frame every half second to /recorder/check, which
applies the offline recorder's face rules. When the singer stops, the WAV and a face
snapshot are saved together, as the offline app did, under data/recordings/.
"""

import json
import os
import re
import secrets
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from ..services import face_check

router = APIRouter(prefix="/recorder", tags=["recorder"])

RECORDINGS_DIR = Path(os.path.expanduser("~/viva-webapp/data/recordings"))
MAX_FRAME_BYTES = 2 * 1024 * 1024
MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024
MAX_AUDIO_BYTES = 60 * 1024 * 1024        # about 11 minutes of 44.1 kHz mono WAV
MAX_SECONDS = 10 * 60


async def _read(upload: UploadFile, limit: int, what: str) -> bytes:
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"The {what} is too large")
    if not data:
        raise HTTPException(400, f"The {what} is empty")
    return data


def _clean(text: str, max_len: int) -> str:
    return re.sub(r"\s+", " ", text or "").strip()[:max_len]


@router.post("/check")
async def check_frame(frame: UploadFile = File(...)):
    data = await _read(frame, MAX_FRAME_BYTES, "camera frame")
    try:
        image = face_check.decode(data)
    except ValueError:
        raise HTTPException(400, "The camera frame is not an image")
    from starlette.concurrency import run_in_threadpool
    return await run_in_threadpool(face_check.check, image)


async def store(name: str, roll: str, song: str, duration_s: float, face_checks: int, face_ok_checks: int,
                audio: UploadFile, face: UploadFile, inspect=None, extra: dict | None = None) -> dict:
    """Check and save one recording. `inspect(wav)` runs before anything is written; its answer is
    kept in the recording's details (and an exception from it stops the save)."""
    from starlette.concurrency import run_in_threadpool
    name, roll, song = _clean(name, 80), _clean(roll, 32).upper(), _clean(song, 120)
    if len(name) < 2:
        raise HTTPException(400, "Enter the singer's name")
    if not (0 < duration_s <= MAX_SECONDS + 5):
        raise HTTPException(400, "Recordings can be up to 10 minutes long")

    wav = await _read(audio, MAX_AUDIO_BYTES, "recording")
    if wav[:4] != b"RIFF" or wav[8:12] != b"WAVE":
        raise HTTPException(400, "The recording must be a WAV file")
    snap = await _read(face, MAX_SNAPSHOT_BYTES, "face snapshot")
    try:
        image = face_check.decode(snap)
    except ValueError:
        raise HTTPException(400, "The face snapshot is not an image")

    analysis = await run_in_threadpool(inspect, wav) if inspect else None
    jpeg, snap_check = await run_in_threadpool(face_check.annotated_jpeg, image)

    face_checks = max(0, face_checks)
    face_ok_checks = min(max(0, face_ok_checks), face_checks)
    stamp = datetime.now()
    session_id = f"session_{stamp:%Y%m%d_%H%M%S}_{secrets.token_hex(3)}"
    folder = RECORDINGS_DIR / session_id
    folder.mkdir(parents=True, exist_ok=False)
    (folder / "audio.wav").write_bytes(wav)
    (folder / "face.jpg").write_bytes(jpeg)
    meta = {
        "id": session_id,
        "name": name,
        "roll": roll,
        "song": song,
        "recorded_at": stamp.isoformat(timespec="seconds"),
        "duration_s": round(duration_s, 1),
        "face_checks": face_checks,
        "face_ok_checks": face_ok_checks,
        "face_ok_percent": round(100 * face_ok_checks / face_checks) if face_checks else None,
        "snapshot_status": snap_check["status"],
        "snapshot_ok": snap_check["ok"],
        **(extra or {}),
    }
    if analysis is not None:
        meta["analysis"] = analysis
    (folder / "meta.json").write_text(json.dumps(meta, indent=2))
    return meta


def recording_file(session_id: str, name: str) -> Path:
    """The path of a saved recording's audio.wav or face.jpg."""
    if not re.fullmatch(r"session_[0-9]{8}_[0-9]{6}_[0-9a-f]{6}", session_id or ""):
        raise HTTPException(404, "Recording not found")
    path = RECORDINGS_DIR / session_id / name
    if not path.is_file():
        raise HTTPException(404, "Recording not found")
    return path


@router.post("/sessions")
async def save_session(
    name: str = Form(...),
    roll: str = Form(""),
    song: str = Form(""),
    duration_s: float = Form(...),
    face_checks: int = Form(0),
    face_ok_checks: int = Form(0),
    audio: UploadFile = File(...),
    face: UploadFile = File(...),
):
    return await store(name, roll, song, duration_s, face_checks, face_ok_checks, audio, face)
