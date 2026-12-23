"""Song recording: a test type sung on camera in Pariksha's music recorder.

The student records the song (the recorder checks their face is in view), the recording is scored
automatically out of 100 (see services/song_score.py) and stored as a completed attempt, so it
shows in the teacher's results, exports, reports and certificates like any other test. The teacher
can listen to the recording and change the score.
"""
import json
import uuid
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..database.db import get_conn
from ..services import results_sync, song_score
from . import recorder
from .student import _has_certificate, _utcnow, _voice_done

router = APIRouter(prefix="/student/song", tags=["song"])
teacher_router = APIRouter(prefix="/professor/events", tags=["song"])

SONG_MAX = 100


def _event(conn, event_id: str):
    e = conn.execute("SELECT e.*, p.display_name AS teacher_name FROM viva_events e "
                     "LEFT JOIN professors p ON p.id = e.professor_id WHERE e.id=?", (event_id,)).fetchone()
    if not e or e["mode"] != "song":
        raise HTTPException(404, "Song recording test not found")
    return e


def _attempt(conn, event_id: str, roll: str):
    """(session row with marks, question log) of a student's finished recording."""
    r = conn.execute(
        """SELECT s.id, s.question_log, s.end_time, m.id AS marks_id, m.total, m.grade
           FROM viva_sessions s JOIN marks m ON m.session_id = s.id
           WHERE s.event_id=? AND s.student_id=? AND s.session_status='completed' ORDER BY s.end_time DESC LIMIT 1""",
        (event_id, roll)).fetchone()
    if not r:
        raise HTTPException(404, "No recording has been sent for this test yet.")
    log = json.loads(r["question_log"] or "[]") if isinstance(r["question_log"], str) else (r["question_log"] or [])
    if not log or not log[0].get("song"):
        raise HTTPException(404, "No recording has been sent for this test yet.")
    return r, log


def _inspect(wav: bytes) -> dict:
    try:
        return song_score.score(wav)
    except song_score.NotEnoughSinging as e:
        raise HTTPException(422, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


def _check_can_sing(conn, event_id: str, roll: str):
    e = _event(conn, event_id)
    row = conn.execute("SELECT es.name, s.name AS student_name FROM event_students es LEFT JOIN students s ON s.id = es.roll_number "
                       "WHERE es.event_id=? AND es.roll_number=?", (e["id"], roll)).fetchone()
    if not row:
        raise HTTPException(403, "You're not on the roster for this test.")
    if _voice_done(conn, e["id"], roll):
        raise HTTPException(409, "You've already sent your recording for this test.")
    return e, row["name"] or row["student_name"] or roll


@router.post("/submit")
async def submit(
    event_id: str = Form(...),
    roll_number: str = Form(...),
    duration_s: float = Form(...),
    face_checks: int = Form(0),
    face_ok_checks: int = Form(0),
    audio: UploadFile = File(...),
    face: Optional[UploadFile] = File(None),
    video: Optional[UploadFile] = File(None),
):
    """Save and score a student's recording. One recording per student and test."""
    from . import viva as viva_routes
    from .professor import song_config_of
    roll = roll_number.strip().upper()
    conn = get_conn()
    try:
        e, name = _check_can_sing(conn, event_id, roll)
    finally:
        conn.close()                       # scoring takes a few seconds: don't hold a connection
    config = song_config_of(e) or {}
    on_camera, length = config.get("video"), config.get("duration_s")
    if on_camera is not False and not face:
        raise HTTPException(400, "This test is sung on camera. Allow the camera and record again.")
    if on_camera and not video:
        raise HTTPException(400, "The video is missing. This test must be recorded on camera.")
    if on_camera is False:
        face = video = None                # the teacher switched the camera off: keep nothing from it
    if length and not length - 3 <= duration_s <= length + 10:
        raise HTTPException(400, f"Your teacher set this recording to {length} seconds. Record it again to the end.")
    meta = await recorder.store(name if len(name) > 1 else roll, roll, config.get("song") or e["title"], duration_s,
                                face_checks, face_ok_checks, audio, face, inspect=_inspect, extra={"event_id": event_id},
                                video=video if on_camera else None)
    found = meta["analysis"]
    score, pct = found["score"], found["score"] / SONG_MAX
    song = {"recording_id": meta["id"], "song": config.get("song", ""), "score": score, "auto_score": score,
            "duration_sec": meta["duration_s"], "face_ok_percent": meta["face_ok_percent"],
            "snapshot_ok": meta["snapshot_ok"], "notes": found["notes"], "in_tune_percent": found["in_tune_percent"],
            "average_cents_off": found["average_cents_off"], "singing_seconds": found["singing_seconds"],
            "video": bool(meta["video"]), "face": face is not None, "teacher_marked": False, "comment": ""}
    entry = {
        "question_number": 1, "node": "Song recording", "level": "medium", "is_followup": False, "type": "song",
        "question": f"Song recording{': ' + config['song'] if config.get('song') else ''}",
        "student_answer": f"Recording scored {score:g}% in tune over {found['notes']} notes",
        "correct_answer": "", "correct_option": "", "is_correct": pct >= 0.5,
        "marks_awarded": score, "max_marks": SONG_MAX, "knowledge": score, "understanding": score, "application": score,
        "song": song,
    }
    now, session_id = _utcnow(), str(uuid.uuid4())
    grade = viva_routes._grade_pct(pct)
    conn = get_conn()
    try:
        _check_can_sing(conn, event_id, roll)          # sent twice at once: keep the first
        conn.execute(
            """INSERT INTO viva_sessions (id, student_id, upload_id, event_id, start_time, end_time, questions_asked,
                                          nodes_covered, question_log, completed, session_status, completion_time)
               VALUES (?,?,?,?,?,?,1,'[]',?,TRUE,'completed',?)""",
            (session_id, roll, "", event_id, (now - timedelta(seconds=duration_s)).isoformat(), now.isoformat(),
             json.dumps([entry]), now.isoformat()))
        conn.execute(
            """INSERT INTO marks (id, student_id, upload_id, session_id, knowledge, understanding, confidence, application,
                                  contribution, total, grade, strong_areas, areas_to_improve, overall_comment, created_at)
               VALUES (?,?,?,?,0,0,0,0,0,?,?,'[]','[]',?,?)""",
            (str(uuid.uuid4()), roll, "", session_id, score, grade,
             f"Song recording: {score:g}% in tune over {found['notes']} notes (automatic score).", now.isoformat()))
        conn.commit()
    finally:
        conn.close()
    results_sync.sync_attempt(session_id)
    return {"ok": True, "score": score, "max_marks": SONG_MAX, "grade": grade, "title": e["title"], "song": song}


@router.get("/result/{event_id}")
async def result(event_id: str, roll_number: str):
    conn = get_conn()
    try:
        e = _event(conn, event_id)
        r, log = _attempt(conn, event_id, roll_number.strip().upper())
        return {"event_id": e["id"], "title": e["title"], "teacher_name": e["teacher_name"] or "",
                "score": float(r["total"]), "max_marks": SONG_MAX, "grade": r["grade"],
                "completed_at": r["end_time"] if isinstance(r["end_time"], str) or r["end_time"] is None else r["end_time"].isoformat(),
                "song": {k: v for k, v in log[0]["song"].items() if k != "recording_id"},
                "certificate": _has_certificate(conn, e["id"], r["total"])}
    finally:
        conn.close()


# ── Teacher: listen, look and re-mark ─────────────────────────

def _teacher_attempt(conn, event_id: str, roll: str, token: str):
    from .professor import _auth, _owned_event
    _owned_event(event_id, _auth(token))
    _event(conn, event_id)
    return _attempt(conn, event_id, roll.strip().upper())


@teacher_router.get("/{event_id}/song/{roll_number}/{part}")
async def recording(event_id: str, roll_number: str, part: str, token: str):
    """The recording (`audio`, `video`) or the snapshot taken at the end (`face`). Only the test's own teacher."""
    names = {"audio": ("audio.wav", "audio/wav"), "face": ("face.jpg", "image/jpeg")}
    if part not in names and part != "video":
        raise HTTPException(404, "Recording not found")
    conn = get_conn()
    try:
        _, log = _teacher_attempt(conn, event_id, roll_number, token)
    finally:
        conn.close()
    if part == "video":
        return recorder.media_response(log[0]["song"]["recording_id"], "video")
    name, kind = names[part]
    return FileResponse(recorder.recording_file(log[0]["song"]["recording_id"], name), media_type=kind,
                        headers={"Cache-Control": "private, no-store"})


@teacher_router.get("/{event_id}/voice/{roll_number}/{part}")
async def voice_recording(event_id: str, roll_number: str, part: str, token: str):
    """What a student submitted for a voice assessment: `audio` (their voice) or `video`. Only the test's own teacher."""
    from .professor import _auth, _owned_event
    if part not in ("audio", "video"):
        raise HTTPException(404, "Recording not found")
    _owned_event(event_id, _auth(token))
    conn = get_conn()
    try:
        r = conn.execute("SELECT question_log FROM viva_sessions WHERE event_id=? AND student_id=? AND session_status='completed' "
                         "ORDER BY end_time DESC LIMIT 1", (event_id, roll_number.strip().upper())).fetchone()
    finally:
        conn.close()
    log = (json.loads(r["question_log"] or "[]") if isinstance(r["question_log"], str) else r["question_log"]) if r else None
    recording_id = ((log[0].get("voice") or {}) if log else {}).get("recording_id")
    return recorder.media_response(recording_id, "vocal" if part == "audio" else "video")


class Remark(BaseModel):
    score: float = Field(ge=0, le=SONG_MAX)
    comment: str = Field("", max_length=500)


@teacher_router.put("/{event_id}/song/{roll_number}/score")
async def remark(event_id: str, roll_number: str, token: str, req: Remark):
    """The teacher's own score replaces the automatic one."""
    from . import viva as viva_routes
    score, comment = round(req.score, 1), req.comment.strip()
    grade = viva_routes._grade_pct(score / SONG_MAX)
    conn = get_conn()
    try:
        r, log = _teacher_attempt(conn, event_id, roll_number, token)
        entry = log[0]
        entry["song"].update(score=score, teacher_marked=True, comment=comment)
        entry.update(marks_awarded=score, knowledge=score, understanding=score, application=score,
                     is_correct=score >= SONG_MAX / 2, student_answer=f"Recording marked {score:g} / {SONG_MAX} by the teacher")
        conn.execute("UPDATE viva_sessions SET question_log=? WHERE id=?", (json.dumps(log), r["id"]))
        conn.execute("UPDATE marks SET total=?, grade=?, overall_comment=? WHERE id=?",
                     (score, grade, f"Song recording: marked {score:g} / {SONG_MAX} by the teacher.{' ' + comment if comment else ''}", r["marks_id"]))
        conn.commit()
    finally:
        conn.close()
    results_sync.sync_attempt(r["id"])
    return {"ok": True, "score": score, "grade": grade}
