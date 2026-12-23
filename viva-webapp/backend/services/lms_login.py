"""Sign-in with a Gurusish LMS account.

Pariksha never stores an LMS password. It asks the LMS login service whether the email and
password are right, reads the person's role and school from the answer, and closes that LMS
session straight away (the LMS counts open sessions towards a school's weekly hours).

The first sign-in makes the matching Pariksha account; lms_links remembers which LMS record
each Pariksha account, school and school group belongs to. Nothing is ever attached to a school
or account that was made in Pariksha itself.

LMS_API_URL sets the LMS address; set it to nothing to switch LMS sign-in off.
"""
import base64, binascii, logging, os, re, secrets, time, uuid
from datetime import datetime
from typing import Optional

import httpx
from fastapi import HTTPException

from ..database.db import get_conn
from . import content_library

log = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")   # the LMS's own rule
UNKNOWN_SCHOOL = "LMS school "         # until a group admin's sign-in, or the super admin, names it
WRONG = "Incorrect email or password."
DOWN = "The LMS isn't answering, so LMS logins can't be checked right now. Please try again in a few minutes."

MAX_FAILS, FAIL_WINDOW = 10, 600       # wrong passwords allowed per email, in seconds
_fails: dict = {}


def _base() -> str:
    return os.getenv("LMS_API_URL", "https://api.gurusish.in").strip().rstrip("/")


def is_lms_email(identifier: str) -> bool:
    return bool(_base()) and len(identifier) <= 254 and bool(EMAIL_RE.match(identifier))


def _now() -> str:
    return datetime.utcnow().isoformat()


# ── asking the LMS ──────────────────────────────────────────

def _check_attempts(email: str):
    cutoff = time.monotonic() - FAIL_WINDOW
    for k in [k for k, v in _fails.items() if v[-1] < cutoff]:
        _fails.pop(k)
    if len([t for t in _fails.get(email, []) if t >= cutoff]) >= MAX_FAILS:
        raise HTTPException(429, "Too many wrong passwords. Wait 10 minutes and try again.")


async def _ask_lms(email: str, password: str) -> dict:
    """The LMS's record of this person, or an HTTPException saying why they can't come in."""
    body = {"username": email, "password": base64.b64encode(password.encode()).decode(),
            # the LMS only keeps a login record when a position is sent; 0,0 = not known
            "addinfo": {"latitude": 0, "longitude": 0}}
    try:
        async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "Pariksha"}) as c:
            r = await c.post(f"{_base()}/auth/api/v1/login", json=body)
            try:
                reply = r.json()
            except ValueError:
                reply = {}
            data = reply.get("data") if isinstance(reply, dict) else None
            if r.status_code == 200 and isinstance(data, dict) and data.get("user_id"):
                try:
                    out = await c.get(f"{_base()}/auth/api/v1/logout",
                                      headers={"Authorization": f"Token {data.get('token')}"})
                    if out.status_code != 200:
                        log.warning("LMS session not closed: HTTP %s", out.status_code)
                except httpx.HTTPError as e:
                    log.warning("LMS session not closed: %s", type(e).__name__)
                return data
    except httpx.HTTPError as e:
        log.warning("LMS sign-in unavailable: %s", type(e).__name__)
        raise HTTPException(503, DOWN)

    message = str(reply.get("message") or "") if isinstance(reply, dict) else ""
    if r.status_code == 403 and message:                    # e.g. the school's weekly hours are used up
        raise HTTPException(403, f"The LMS says: {message[:200]}")
    if r.status_code in (400, 401):
        if "disabled" in message or "registration" in message:
            raise HTTPException(403, f"The LMS says: {message[:200]}")
        _fails.setdefault(email, []).append(time.monotonic())
        raise HTTPException(401, WRONG)
    log.warning("LMS sign-in failed: HTTP %s", r.status_code)
    raise HTTPException(503, DOWN)


def _roles(data: dict) -> set:
    """Role names; the LMS sends each one base64-encoded."""
    out = set()
    for r in data.get("roles") or []:
        try:
            out.add(base64.b64decode(str(r.get("code") or "")).decode().strip().lower())
        except (binascii.Error, UnicodeDecodeError, AttributeError):
            pass
    return out


# ── links between LMS records and Pariksha ones ─────────────

_TABLE = {"school": "schools", "group": "school_groups", "admin": "admins",
          "teacher": "professors", "student": "students"}


def _linked(conn, kind: str, lms_id: str, email: Optional[str] = None) -> Optional[str]:
    """The Pariksha id for an LMS record. A student a teacher added by email, who hasn't signed
    in before, is found by that email and linked now."""
    row = conn.execute("SELECT local_id FROM lms_links WHERE kind=? AND lms_id=?", (kind, lms_id)).fetchone()
    if not row and email:
        row = conn.execute("SELECT local_id FROM lms_links WHERE kind=? AND email=? AND lms_id IS NULL",
                           (kind, email)).fetchone()
    if not row:
        return None
    local = row["local_id"]
    if not conn.execute(f"SELECT 1 FROM {_TABLE[kind]} WHERE id=?", (local,)).fetchone():
        conn.execute("DELETE FROM lms_links WHERE kind=? AND local_id=?", (kind, local))   # removed in Pariksha
        return None
    if email:
        conn.execute("UPDATE lms_links SET email=NULL WHERE kind=? AND email=? AND local_id<>?", (kind, email, local))
        conn.execute("UPDATE lms_links SET lms_id=?, email=? WHERE kind=? AND local_id=?", (lms_id, email, kind, local))
    return local


def _link(conn, kind: str, local_id: str, lms_id: Optional[str], email: Optional[str] = None):
    if email:
        conn.execute("UPDATE lms_links SET email=NULL WHERE kind=? AND email=?", (kind, email))
    conn.execute("INSERT INTO lms_links (kind, local_id, lms_id, email, created_at) VALUES (?,?,?,?,?)",
                 (kind, local_id, lms_id, email, _now()))


def is_linked(conn, kind: str, local_id: str) -> bool:
    return conn.execute("SELECT 1 FROM lms_links WHERE kind=? AND local_id=?", (kind, local_id)).fetchone() is not None


def _code(conn, table: str, prefix: str, lms_id: str) -> str:
    code = prefix + re.sub(r"[^A-Z0-9]", "", lms_id.upper())[:6]
    while conn.execute(f"SELECT 1 FROM {table} WHERE code=?", (code,)).fetchone():
        code = prefix + secrets.token_hex(4).upper()
    return code


def _school(conn, lms_id, name: str = "") -> str:
    lms_id, name = str(lms_id), (name or "").strip()
    sid = _linked(conn, "school", lms_id)
    if sid:
        if name:       # replaces only the placeholder, never a name an admin chose
            conn.execute("UPDATE schools SET name=? WHERE id=? AND name LIKE ?", (name, sid, UNKNOWN_SCHOOL + "%"))
        return sid
    sid = f"school_{uuid.uuid4().hex[:10]}"
    code = _code(conn, "schools", "LMS", lms_id)
    conn.execute("INSERT INTO schools (id, name, code, city, created_at) VALUES (?,?,?,?,?)",
                 (sid, name or UNKNOWN_SCHOOL + code[3:], code, "", _now()))
    _link(conn, "school", sid, lms_id)
    content_library.add_course_book(conn, sid)
    return sid


def _staff(conn, kind: str, data: dict, email: str, name: str, school_id: Optional[str],
           role: str = "", group_id: Optional[str] = None) -> dict:
    table, lms_id = _TABLE[kind], str(data["user_id"])
    local = _linked(conn, kind, lms_id, email)
    username = email
    if conn.execute(f"SELECT 1 FROM {table} WHERE username=? AND id<>?", (email, local or "")).fetchone():
        username = f"lms:{email}"      # a login made in Pariksha already uses this email
    if not local:
        local = f"{'admin' if kind == 'admin' else 'prof'}_{uuid.uuid4().hex[:10]}"
        # not a password hash, so no password opens this account from Pariksha's side
        conn.execute(f"INSERT INTO {table} (id, username, password_hash, display_name, created_at) VALUES (?,?,?,?,?)",
                     (local, username, "lms:" + secrets.token_hex(32), name, _now()))
        _link(conn, kind, local, lms_id, email)
    conn.execute(f"UPDATE {table} SET username=?, display_name=?, school_id=? WHERE id=?", (username, name, school_id, local))
    if kind == "admin":
        conn.execute("UPDATE admins SET role=?, group_id=? WHERE id=?", (role, group_id, local))
    return dict(conn.execute(f"SELECT * FROM {table} WHERE id=?", (local,)).fetchone())


def _group(conn, data: dict, name: str) -> str:
    """The group admin's schools, kept the same as in the LMS."""
    lms_id = str(data.get("group_admin_user_id") or data["user_id"])
    gid = _linked(conn, "group", lms_id)
    if not gid:
        gid = f"group_{uuid.uuid4().hex[:10]}"
        conn.execute("INSERT INTO school_groups (id, name, code, created_at) VALUES (?,?,?,?)",
                     (gid, f"{name}'s schools", _code(conn, "school_groups", "LMS", lms_id), _now()))
        _link(conn, "group", gid, lms_id)
    sids = [_school(conn, s["id"], s.get("name") or "") for s in data.get("schools") or [] if s.get("id")]
    for r in conn.execute("SELECT id FROM schools WHERE group_id=?", (gid,)).fetchall():
        if r["id"] not in sids and is_linked(conn, "school", r["id"]):
            conn.execute("UPDATE schools SET group_id=NULL WHERE id=?", (r["id"],))
    for sid in sids:
        conn.execute("UPDATE schools SET group_id=? WHERE id=? AND group_id IS NULL", (gid, sid))
    return gid


# ── students ────────────────────────────────────────────────

def _new_student(conn, name: str, school_id: Optional[str]) -> str:
    """LMS students get a roll number of their own, so it can't clash with one already in use."""
    roll = f"LMS-{secrets.token_hex(4).upper()}"
    while conn.execute("SELECT 1 FROM students WHERE id=?", (roll,)).fetchone():
        roll = f"LMS-{secrets.token_hex(4).upper()}"
    conn.execute("INSERT INTO students (id,roll_number,name,master_folder,total_uploads,created_at,roster_uploaded,school_id) "
                 "VALUES (?,?,?,?,0,?,FALSE,?)", (roll, roll, name, "", _now(), school_id))
    return roll


def student_for_email(conn, email: str, name: str, school_id: Optional[str]) -> tuple[str, str]:
    """(roll number, name) of the LMS student with this email, for a teacher's roster. Someone who
    has never signed in gets a place now, which their first LMS sign-in takes over."""
    email = email.strip().lower()
    row = conn.execute("SELECT s.id, s.name FROM lms_links l JOIN students s ON s.id = l.local_id "
                       "WHERE l.kind='student' AND l.email=?", (email,)).fetchone()
    if row:
        return row["id"], row["name"]
    name = name or email.split("@")[0]
    conn.execute("DELETE FROM lms_links WHERE kind='student' AND email=?", (email,))   # student was removed
    roll = _new_student(conn, name, school_id)
    _link(conn, "student", roll, None, email)
    return roll, name


def _student(conn, data: dict, email: str, name: str, school_id: str) -> dict:
    lms_id = str(data["user_id"])
    roll = _linked(conn, "student", lms_id, email)
    seen = bool(roll)
    if roll:
        conn.execute("UPDATE students SET name=?, school_id=? WHERE id=?", (name, school_id, roll))
        conn.execute("UPDATE event_students SET name=? WHERE roll_number=?", (name, roll))
    else:
        roll = _new_student(conn, name, school_id)
        _link(conn, "student", roll, lms_id, email)
    return {"kind": "student", "roll": roll, "student_id": roll, "name": name, "is_returning": seen, "uploads": []}


# ── sign-in ─────────────────────────────────────────────────

async def sign_in(identifier: str, password: str) -> dict:
    """Same answer as Pariksha's own sign-in: {"kind": "admin" | "teacher" | "student", ...}."""
    from ..routes import admin, professor
    email = identifier.strip().lower()
    _check_attempts(email)
    data = await _ask_lms(email, password)
    _fails.pop(email, None)

    # no awaits from here on, so two first sign-ins can't both create the same school
    roles, school = _roles(data), data.get("school_id")
    name = re.sub(r"\s+", " ", str(data.get("name") or "")).strip()[:80] or email.split("@")[0]
    known = roles & {"group_admin", "school", "teacher", "student"}
    if not known:
        raise HTTPException(403, "LMS administrator accounts can't open Pariksha. Use your Pariksha admin login."
                            if "admin" in roles else "Your LMS account has no role that Pariksha can use.")
    if "group_admin" not in known and not school:
        raise HTTPException(403, "Your LMS account isn't linked to a school yet. Please ask your school's admin.")

    conn = get_conn()
    try:
        if "group_admin" in known:
            a = _staff(conn, "admin", data, email, name, None, "group", _group(conn, data, name))
        elif "school" in known:
            a = _staff(conn, "admin", data, email, name, _school(conn, school), "school")
        elif "teacher" in known:
            a = _staff(conn, "teacher", data, email, name, _school(conn, school))
        else:
            a = _student(conn, data, email, name, _school(conn, school))
        conn.commit()
    finally:
        conn.close()
    if known & {"group_admin", "school"}:
        return {"kind": "admin", **admin.login_result(a)}
    return {"kind": "teacher", **professor.login_result(a)} if "teacher" in known else a
