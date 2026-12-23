"""Music Gym: free practice on the Gurusish Music Platform, reported back to Pariksha.

1. Pariksha gives each student one gym link token (/student/gym/link) and puts it on the
   Music Gym buttons.
2. The music platform keeps the token in that browser and, after every Swarasthana Exercise or
   Varisai Studio session, posts the session here (/student/gym/activity).
3. The student's "Gym activity" tab lists it (GET /student/gym/activity).

Practice is not marked: nothing here touches results, marks or certificates.
"""
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..database.db import get_conn

router = APIRouter(prefix="/student/gym", tags=["music-gym"])
teacher_router = APIRouter(prefix="/professor/gym", tags=["music-gym"])

MAX_BATCH = 100
MAX_LIST = 500
MAX_DETAIL = 12000


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _iso(v) -> str:
    if isinstance(v, datetime):
        return (v if v.tzinfo else v.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    s = str(v).replace(" ", "T")
    # the database layer hands timestamps back as naive UTC text; mark them as UTC for browsers
    return s if s.endswith("Z") or "+" in s[10:] or s[10:].count("-") else s + "Z"


def _student(conn, roll: str):
    row = conn.execute("SELECT id, name FROM students WHERE id=?", (roll,)).fetchone()
    if not row:
        raise HTTPException(404, "Student not found. Sign in to Pariksha first.")
    return row


def _link(conn, token: str):
    row = conn.execute("SELECT token, roll_number FROM gym_links WHERE token=?", ((token or "").strip(),)).fetchone()
    if not row:
        raise HTTPException(404, "This Music Gym link isn't valid. Open the Music Gym again from Pariksha.")
    return row


class LinkRequest(BaseModel):
    roll_number: str


@router.post("/link")
async def gym_link(req: LinkRequest):
    """The student's Music Gym token (made once, then reused)."""
    roll = req.roll_number.strip().upper()
    conn = get_conn()
    try:
        _student(conn, roll)
        row = conn.execute("SELECT token FROM gym_links WHERE roll_number=? ORDER BY created_at LIMIT 1", (roll,)).fetchone()
        if row:
            return {"token": row["token"]}
        token = secrets.token_urlsafe(24)
        conn.execute("INSERT INTO gym_links (token, roll_number, created_at) VALUES (?,?,?)", (token, roll, _now()))
        conn.commit()
        return {"token": token}
    finally:
        conn.close()


@router.get("/link")
async def gym_link_info(token: str):
    """Who a token belongs to, for the music platform's 'linked to Pariksha' note."""
    conn = get_conn()
    try:
        link = _link(conn, token)
        s = _student(conn, link["roll_number"])
        return {"student_name": s["name"], "roll_number": link["roll_number"]}
    finally:
        conn.close()


class GymSession(BaseModel):
    id: str = Field(min_length=1, max_length=64)            # the music platform's session id
    kind: Literal["voice", "studio"]
    at: str = Field(min_length=10, max_length=40)           # ISO time the session ended
    title: str = Field(default="", max_length=200)
    raga: str = Field(default="", max_length=80)
    bpm: Optional[float] = Field(default=None, ge=0, le=1000)
    duration_sec: float = Field(default=0, ge=0, le=6 * 3600)
    score: Optional[float] = Field(default=None, ge=0, le=100)   # voice match / Self Test average
    notes: Optional[int] = Field(default=None, ge=0, le=100000)  # notes the microphone scored
    detail: Optional[dict] = None


class ActivityPost(BaseModel):
    token: str
    sessions: list[GymSession] = Field(max_length=MAX_BATCH)


@router.post("/activity")
async def gym_activity_post(req: ActivityPost):
    """Store (or update) practice sessions. Sending the same session again updates it, e.g. when its
    Self Test score arrives after the session was first sent."""
    conn = get_conn()
    try:
        link = _link(conn, req.token)
        roll = link["roll_number"]
        now = _now()
        for s in req.sessions:
            try:
                at = datetime.fromisoformat(s.at.replace("Z", "+00:00")).astimezone(timezone.utc).isoformat()
            except ValueError:
                raise HTTPException(400, f"Session {s.id} has an unreadable time.")
            d = s.detail or {}
            if len(json.dumps(d)) > MAX_DETAIL:          # leave out the whole session, never cut the JSON in the middle
                d = {k: v for k, v in d.items() if k != "raw"}
            detail = json.dumps(d) if len(json.dumps(d)) <= MAX_DETAIL else "{}"
            conn.execute(
                """INSERT INTO gym_activity (id, roll_number, music_session_id, kind, at, title, raga, bpm, duration_sec,
                                             score, notes, detail, received_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT (roll_number, music_session_id) DO UPDATE SET
                       kind=excluded.kind, at=excluded.at, title=excluded.title, raga=excluded.raga, bpm=excluded.bpm,
                       duration_sec=excluded.duration_sec, score=excluded.score, notes=excluded.notes,
                       detail=excluded.detail, received_at=excluded.received_at""",
                (str(uuid.uuid4()), roll, s.id, s.kind, at, s.title.strip(), s.raga.strip(), s.bpm,
                 round(s.duration_sec, 1), None if s.score is None else round(s.score, 1), s.notes, detail, now))
        conn.commit()
        return {"ok": True, "saved": len(req.sessions)}
    finally:
        conn.close()


@router.get("/history")
async def gym_history(token: str):
    """Everything this student practised, on any computer, so the music platform can show it wherever they sign in."""
    conn = get_conn()
    try:
        return {"sessions": _activity(conn, _link(conn, token)["roll_number"], raw=True)["activities"]}
    finally:
        conn.close()


@router.get("/activity")
async def gym_activity_list(roll_number: str):
    """A student's Music Gym sessions, newest first, with totals."""
    roll = roll_number.strip().upper()
    conn = get_conn()
    try:
        return _activity(conn, roll)
    finally:
        conn.close()


def _activity(conn, roll: str, raw: bool = False) -> dict:
    rows = conn.execute(
        """SELECT music_session_id, kind, at, title, raga, bpm, duration_sec, score, notes, detail
           FROM gym_activity WHERE roll_number=? ORDER BY at DESC LIMIT ?""", (roll, MAX_LIST)).fetchall()
    items = []
    for r in rows:
        d = r["detail"]
        d = json.loads(d) if isinstance(d, str) and d else (d or {})
        if not raw:
            d = {k: v for k, v in d.items() if k != "raw"}
        items.append({"id": r["music_session_id"], "kind": r["kind"], "at": _iso(r["at"]), "title": r["title"] or "",
                      "raga": r["raga"] or "", "bpm": r["bpm"], "duration_sec": r["duration_sec"] or 0,
                      "score": r["score"], "notes": r["notes"],
                      "detail": d})
    scored = [i["score"] for i in items if i["score"] is not None]
    return {
        "activities": items,
        "summary": {
            "sessions": len(items),
            "minutes": round(sum(i["duration_sec"] for i in items) / 60, 1),
            "voice_sessions": sum(1 for i in items if i["kind"] == "voice"),
            "studio_sessions": sum(1 for i in items if i["kind"] == "studio"),
            "average_score": round(sum(scored) / len(scored), 1) if scored else None,
            "last_at": items[0]["at"] if items else None,
        },
    }


# ── Teachers: the gym activity of every student on their rosters ─────────────────────

def _teacher(token: str) -> dict:
    from .professor import _auth
    return _auth(token)


_ROSTER = """SELECT DISTINCT es.roll_number FROM event_students es
             JOIN viva_events e ON e.id = es.event_id WHERE e.professor_id=?"""


@teacher_router.get("")
async def teacher_gym(token: str):
    """One row per student on this teacher's rosters, with their Music Gym totals."""
    prof = _teacher(token)
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    conn = get_conn()
    try:
        rolls = [r["roll_number"] for r in conn.execute(_ROSTER, (prof["id"],)).fetchall()]
        names = {}
        for r in conn.execute(
                f"""SELECT es.roll_number, es.name FROM event_students es JOIN viva_events e ON e.id = es.event_id
                    WHERE e.professor_id=? AND es.name IS NOT NULL AND TRIM(es.name) <> ''""", (prof["id"],)).fetchall():
            names.setdefault(r["roll_number"], r["name"])
        for r in conn.execute(f"SELECT s.id, s.name FROM students s WHERE s.id IN ({_ROSTER})", (prof["id"],)).fetchall():
            names[r["id"]] = r["name"] or names.get(r["id"])
        stats = {r["roll_number"]: r for r in conn.execute(
            f"""SELECT roll_number, COUNT(*) AS sessions, COALESCE(SUM(duration_sec), 0) AS seconds, AVG(score) AS avg_score,
                       MAX(at) AS last_at, SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END) AS week,
                       SUM(CASE WHEN kind = 'voice' THEN 1 ELSE 0 END) AS voice
                FROM gym_activity WHERE roll_number IN ({_ROSTER}) GROUP BY roll_number""",
            (week_ago, prof["id"])).fetchall()}
    finally:
        conn.close()
    students = []
    for roll in rolls:
        st = stats.get(roll)
        students.append({
            "roll_number": roll, "name": names.get(roll) or roll,
            "sessions": int(st["sessions"]) if st else 0,
            "sessions_this_week": int(st["week"] or 0) if st else 0,
            "voice_sessions": int(st["voice"] or 0) if st else 0,
            "minutes": round(float(st["seconds"]) / 60, 1) if st else 0.0,
            "average_score": round(float(st["avg_score"]), 1) if st and st["avg_score"] is not None else None,
            "last_at": _iso(st["last_at"]) if st and st["last_at"] else None,
        })
    students.sort(key=lambda x: x["last_at"] or "", reverse=True)
    active = [x for x in students if x["sessions_this_week"]]
    scored = [x["average_score"] for x in students if x["average_score"] is not None]
    return {
        "students": students,
        "summary": {
            "students": len(students),
            "practising_this_week": len(active),
            "sessions": sum(x["sessions"] for x in students),
            "minutes": round(sum(x["minutes"] for x in students), 1),
            "average_score": round(sum(scored) / len(scored), 1) if scored else None,
        },
    }


@teacher_router.get("/{roll_number}")
async def teacher_gym_student(roll_number: str, token: str):
    """One student's Music Gym sessions, for a teacher who has them on a roster."""
    prof = _teacher(token)
    roll = roll_number.strip().upper()
    conn = get_conn()
    try:
        if not conn.execute(_ROSTER + " AND es.roll_number=?", (prof["id"], roll)).fetchone():
            raise HTTPException(404, "That student isn't on any of your rosters.")
        return _activity(conn, roll)
    finally:
        conn.close()
