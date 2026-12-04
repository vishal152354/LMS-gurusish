"""
Admin console API — two kinds of admin share it:

  super admin   role='super'   sees and manages every school (schools, school admins and all
                               of their data); may filter any list with ?school_id=
  school admin  role='school'  sees and manages one school: its admins, teachers, students,
                               content library and test results

Everything a school owns is scoped by school_id: professors, students, admins and library
uploads carry it; a test belongs to the school of the teacher who made it.
"""
import os, re, hashlib, hmac, uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from ..database.db import get_conn, _hash
from ..services import content_library

router = APIRouter(prefix="/admin", tags=["admin"])


# ═══════════════════════════════════════════════════════════
#  AUTH  (same stateless token scheme as teachers, own namespace)
# ═══════════════════════════════════════════════════════════

def _make_token(admin_id: str, pw_hash: str) -> str:
    secret = os.getenv("TOKEN_SECRET", "viva-secret-2026")
    return hashlib.sha256(f"admin:{admin_id}:{pw_hash}:{secret}".encode()).hexdigest()

def _auth(token: str) -> dict:
    conn = get_conn()
    rows = conn.execute("SELECT * FROM admins").fetchall()
    conn.close()
    for a in rows:
        if hmac.compare_digest(token, _make_token(a["id"], a["password_hash"])):
            return dict(a)
    raise HTTPException(401, "Invalid or expired token. Please log in again.")


def is_super(a: dict) -> bool:
    return a.get("role") == "super"

def _require_super(a: dict):
    if not is_super(a):
        raise HTTPException(403, "Only the super admin can do this.")

def _scope(a: dict, school_id: Optional[str] = None) -> Optional[str]:
    """The school a request is limited to: a school admin's own school, or for the super
    admin the school picked in the filter (None = every school)."""
    if is_super(a):
        return school_id or None
    return a["school_id"]

def _check_school(a: dict, school_id: Optional[str]):
    """404 when a school admin reaches for another school's record."""
    if not is_super(a) and school_id != a["school_id"]:
        raise HTTPException(404, "Not found")

def _target_school(a: dict, school_id: Optional[str]) -> str:
    """The school a new record goes into. A school admin always adds to their own school;
    the super admin must say which school."""
    if not is_super(a):
        return a["school_id"]
    if not school_id:
        raise HTTPException(400, "Choose a school first.")
    conn = get_conn()
    ok = conn.execute("SELECT 1 FROM schools WHERE id=?", (school_id,)).fetchone()
    conn.close()
    if not ok:
        raise HTTPException(404, "School not found")
    return school_id

def _school_name(conn, school_id: Optional[str]) -> str:
    if not school_id:
        return ""
    r = conn.execute("SELECT name FROM schools WHERE id=?", (school_id,)).fetchone()
    return r["name"] if r else ""

def _where(scope: Optional[str], col: str = "school_id") -> tuple[str, tuple]:
    return (f" WHERE {col}=?", (scope,)) if scope else ("", ())


def _profile(a: dict) -> dict:
    conn = get_conn()
    name = _school_name(conn, a.get("school_id"))
    conn.close()
    return {"admin_id": a["id"], "username": a["username"], "display_name": a["display_name"],
            "role": "super" if is_super(a) else "school", "school_id": a.get("school_id"), "school_name": name}


class LoginRequest(BaseModel):
    username: str
    password: str

@router.post("/login")
async def admin_login(req: LoginRequest):
    conn = get_conn()
    a = conn.execute("SELECT * FROM admins WHERE username=?", (req.username.strip(),)).fetchone()
    conn.close()
    if not a or not hmac.compare_digest(a["password_hash"], _hash(req.password)):
        raise HTTPException(401, "Invalid username or password")
    return {"token": _make_token(a["id"], a["password_hash"]), **_profile(dict(a))}


@router.get("/me")
async def admin_me(token: str):
    return _profile(_auth(token))


@router.get("/stats")
async def admin_stats(token: str, school_id: Optional[str] = None):
    a = _auth(token)
    scope = _scope(a, school_id)
    conn = get_conn()
    w, p = _where(scope)
    teachers = conn.execute(f"SELECT COUNT(*) FROM professors{w}", p).fetchone()[0]
    students = conn.execute(f"SELECT COUNT(*) FROM students{w}", p).fetchone()[0]
    admins = conn.execute(f"SELECT COUNT(*) FROM admins{w}", p).fetchone()[0]
    content = conn.execute(f"SELECT COUNT(*) FROM uploads WHERE is_library=TRUE{' AND school_id=?' if scope else ''}", p).fetchone()[0]
    ev_join = " JOIN professors p ON p.id = e.professor_id WHERE p.school_id=?" if scope else ""
    tests = conn.execute(f"SELECT COUNT(*) FROM viva_events e{ev_join}", p).fetchone()[0]
    attempts = conn.execute(
        f"SELECT COUNT(*) FROM viva_sessions s JOIN viva_events e ON e.id = s.event_id"
        f"{' JOIN professors p ON p.id = e.professor_id' if scope else ''}"
        f" WHERE s.session_status='completed'{' AND p.school_id=?' if scope else ''}", p).fetchone()[0]
    out = {"teachers": teachers, "students": students, "tests": tests, "content": content,
           "attempts": attempts, "admins": admins}
    if is_super(a) and not scope:
        out["schools"] = conn.execute("SELECT COUNT(*) FROM schools").fetchone()[0]
    conn.close()
    return out


# ═══════════════════════════════════════════════════════════
#  SCHOOLS  (the super admin creates and manages them; a school admin sees their own)
# ═══════════════════════════════════════════════════════════

class SchoolRequest(BaseModel):
    name: str
    code: Optional[str] = None
    city: Optional[str] = ""


def _school_counts(conn, sid: str) -> dict:
    one = lambda sql: conn.execute(sql, (sid,)).fetchone()[0]
    scores = conn.execute(
        """SELECT m.total, e.total_marks FROM marks m
           JOIN viva_sessions s ON s.id = m.session_id
           JOIN viva_events e ON e.id = s.event_id
           JOIN professors p ON p.id = e.professor_id
           WHERE p.school_id=? AND m.total IS NOT NULL AND e.total_marks > 0""", (sid,)).fetchall()
    avg = round(sum(float(r[0]) / float(r[1]) for r in scores) / len(scores) * 100) if scores else None
    return {
        "admins":   one("SELECT COUNT(*) FROM admins WHERE school_id=?"),
        "teachers": one("SELECT COUNT(*) FROM professors WHERE school_id=?"),
        "students": one("SELECT COUNT(*) FROM students WHERE school_id=?"),
        "content":  one("SELECT COUNT(*) FROM uploads WHERE is_library=TRUE AND school_id=?"),
        "tests":    one("SELECT COUNT(*) FROM viva_events e JOIN professors p ON p.id=e.professor_id WHERE p.school_id=?"),
        "attempts": len(scores),
        "average_pct": avg,
    }


@router.get("/schools")
async def list_schools(token: str):
    a = _auth(token)
    conn = get_conn()
    if is_super(a):
        rows = conn.execute("SELECT * FROM schools ORDER BY name").fetchall()
    else:
        rows = conn.execute("SELECT * FROM schools WHERE id=?", (a["school_id"],)).fetchall()
    out = [{"id": r["id"], "name": r["name"], "code": r["code"], "city": r["city"],
            "created_at": r["created_at"],
            "certificates_enabled": bool(r["certificates_enabled"]),
            "certificate_min_pct": float(r["certificate_min_pct"] or 0),
            **_school_counts(conn, r["id"])} for r in rows]
    conn.close()
    return out


def _clean_code(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (code or "").upper())[:12]


@router.post("/schools")
async def create_school(token: str, req: SchoolRequest):
    _require_super(_auth(token))
    name = req.name.strip()
    if len(name) < 3:
        raise HTTPException(400, "Give the school a name.")
    code = _clean_code(req.code or "".join(w[0] for w in name.split() if w)) or "SCHOOL"
    conn = get_conn()
    base, n = code, 2
    while conn.execute("SELECT 1 FROM schools WHERE code=?", (code,)).fetchone():
        if req.code:
            conn.close()
            raise HTTPException(409, f"The code {code} is already used by another school.")
        code, n = f"{base}{n}", n + 1
    sid = f"school_{uuid.uuid4().hex[:10]}"
    conn.execute("INSERT INTO schools (id, name, code, city, created_at) VALUES (?,?,?,?,?)",
                 (sid, name, code, (req.city or "").strip(), datetime.utcnow().isoformat()))
    conn.commit()
    conn.close()
    return {"id": sid, "name": name, "code": code, "city": (req.city or "").strip()}


@router.patch("/schools/{school_id}")
async def update_school(school_id: str, token: str, req: SchoolRequest):
    _require_super(_auth(token))
    name = req.name.strip()
    if len(name) < 3:
        raise HTTPException(400, "Give the school a name.")
    conn = get_conn()
    cur = conn.execute("UPDATE schools SET name=?, city=? WHERE id=?", (name, (req.city or "").strip(), school_id))
    conn.commit()
    conn.close()
    if not cur.rowcount:
        raise HTTPException(404, "School not found")
    return {"ok": True}


class CertificateSettings(BaseModel):
    enabled: bool
    min_pct: float = 0


@router.put("/schools/{school_id}/certificates")
async def set_certificates(school_id: str, token: str, req: CertificateSettings):
    """Super admin: let this school's teachers issue course-completion certificates to students
    who completed a test (scoring at least min_pct percent)."""
    _require_super(_auth(token))
    if not 0 <= req.min_pct <= 100:
        raise HTTPException(400, "The minimum score must be between 0 and 100%.")
    conn = get_conn()
    cur = conn.execute("UPDATE schools SET certificates_enabled=?, certificate_min_pct=? WHERE id=?",
                       (req.enabled, round(req.min_pct, 2), school_id))
    conn.commit()
    conn.close()
    if not cur.rowcount:
        raise HTTPException(404, "School not found")
    return {"ok": True, "enabled": req.enabled, "min_pct": round(req.min_pct, 2)}


@router.delete("/schools/{school_id}")
async def delete_school(school_id: str, token: str):
    _require_super(_auth(token))
    conn = get_conn()
    counts = _school_counts(conn, school_id)
    left = {k: v for k, v in counts.items() if k in ("admins", "teachers", "students", "content") and v}
    if left:
        conn.close()
        raise HTTPException(409, "Remove this school's " + ", ".join(f"{v} {k}" for k, v in left.items())
                            + " before deleting it.")
    cur = conn.execute("DELETE FROM schools WHERE id=?", (school_id,))
    conn.commit()
    conn.close()
    if not cur.rowcount:
        raise HTTPException(404, "School not found")
    return {"ok": True}


# ═══════════════════════════════════════════════════════════
#  ADMINS  (school admins; the super admin manages all of them)
# ═══════════════════════════════════════════════════════════

class AccountRequest(BaseModel):
    username: str
    password: str
    display_name: str
    school_id: Optional[str] = None

class PasswordReset(BaseModel):
    password: str

def _check_password(pw: str):
    if len(pw) < 8:
        raise HTTPException(400, "Password must be at least 8 characters.")

def _check_username(conn, username: str) -> str:
    u = username.strip()
    if not re.fullmatch(r"[A-Za-z0-9._-]{3,40}", u):
        raise HTTPException(400, "Usernames are 3–40 letters, numbers, dots, dashes or underscores.")
    if conn.execute("SELECT 1 FROM admins WHERE username=? UNION SELECT 1 FROM professors WHERE username=?",
                    (u, u)).fetchone():
        raise HTTPException(409, f"The username {u} is already taken.")
    return u


@router.get("/admins")
async def list_admins(token: str, school_id: Optional[str] = None):
    a = _auth(token)
    scope = _scope(a, school_id)
    conn = get_conn()
    sql = ("SELECT a.id, a.username, a.display_name, a.role, a.school_id, a.created_at, s.name AS school_name "
           "FROM admins a LEFT JOIN schools s ON s.id = a.school_id")
    rows = conn.execute(sql + (" WHERE a.school_id=?" if scope else "") + " ORDER BY a.role DESC, s.name, a.username",
                        (scope,) if scope else ()).fetchall()
    conn.close()
    return [{**dict(r), "school_name": r["school_name"] or "", "is_you": r["id"] == a["id"]} for r in rows]


@router.post("/admins")
async def create_admin(token: str, req: AccountRequest):
    a = _auth(token)
    sid = _target_school(a, req.school_id)
    _check_password(req.password)
    conn = get_conn()
    username = _check_username(conn, req.username)
    aid = f"admin_{uuid.uuid4().hex[:10]}"
    conn.execute("INSERT INTO admins (id, username, password_hash, display_name, role, school_id, created_at) "
                 "VALUES (?,?,?,?,?,?,?)",
                 (aid, username, _hash(req.password), req.display_name.strip() or "School admin", "school", sid,
                  datetime.utcnow().isoformat()))
    conn.commit()
    conn.close()
    return {"id": aid, "username": username}


def _admin_in_scope(a: dict, admin_id: str) -> dict:
    conn = get_conn()
    t = conn.execute("SELECT * FROM admins WHERE id=?", (admin_id,)).fetchone()
    conn.close()
    if not t:
        raise HTTPException(404, "Admin not found")
    if t["role"] == "super" and t["id"] != a["id"]:
        raise HTTPException(403, "The super admin account can't be changed here.")
    if t["role"] != "super":
        _check_school(a, t["school_id"])
    return dict(t)


@router.post("/admins/{admin_id}/password")
async def reset_admin_password(admin_id: str, token: str, req: PasswordReset):
    a = _auth(token)
    _admin_in_scope(a, admin_id)
    _check_password(req.password)
    conn = get_conn()
    conn.execute("UPDATE admins SET password_hash=? WHERE id=?", (_hash(req.password), admin_id))
    conn.commit()
    conn.close()
    return {"ok": True}


@router.delete("/admins/{admin_id}")
async def delete_admin(admin_id: str, token: str):
    a = _auth(token)
    t = _admin_in_scope(a, admin_id)
    if t["id"] == a["id"]:
        raise HTTPException(400, "You can't remove your own account.")
    conn = get_conn()
    conn.execute("DELETE FROM admins WHERE id=?", (admin_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


# ═══════════════════════════════════════════════════════════
#  CONTENT LIBRARY  (admins upload; teachers of the same school build tests from it)
# ═══════════════════════════════════════════════════════════

class RenameRequest(BaseModel):
    display_name: str


@router.post("/content/upload")
async def upload_content(background_tasks: BackgroundTasks, token: str = Form(...), file: UploadFile = File(...),
                         school_id: Optional[str] = Form(None)):
    a = _auth(token)
    sid = _target_school(a, school_id)
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "That file is empty.")
    return content_library.store_upload(a["id"], a["display_name"] or "Administrator", file.filename, raw,
                                        background_tasks, school_id=sid)


@router.post("/content/{upload_id}/retry")
async def retry_content(upload_id: str, background_tasks: BackgroundTasks, token: str):
    a = _auth(token)
    _check_school(a, content_library.upload_school(upload_id))
    return content_library.retry_upload(upload_id, background_tasks)


@router.get("/content")
async def list_content(token: str, school_id: Optional[str] = None):
    a = _auth(token)
    return content_library.list_library(_scope(a, school_id))


@router.patch("/content/{upload_id}")
async def rename_content(upload_id: str, req: RenameRequest, token: str):
    a = _auth(token)
    _check_school(a, content_library.upload_school(upload_id))
    return content_library.rename_upload(upload_id, req.display_name)


@router.delete("/content/{upload_id}")
async def delete_content(upload_id: str, token: str):
    a = _auth(token)
    _check_school(a, content_library.upload_school(upload_id))
    return content_library.delete_upload(upload_id)


# ═══════════════════════════════════════════════════════════
#  TEACHERS  (stored in the professors table)
# ═══════════════════════════════════════════════════════════

def _teacher_school(teacher_id: str) -> Optional[str]:
    conn = get_conn()
    t = conn.execute("SELECT school_id FROM professors WHERE id=?", (teacher_id,)).fetchone()
    conn.close()
    if not t:
        raise HTTPException(404, "Teacher not found")
    return t["school_id"]


@router.get("/teachers")
async def list_teachers(token: str, school_id: Optional[str] = None):
    a = _auth(token)
    scope = _scope(a, school_id)
    conn = get_conn()
    rows = conn.execute(
        "SELECT p.id, p.username, p.display_name, p.created_at, p.school_id, s.name AS school_name "
        "FROM professors p LEFT JOIN schools s ON s.id = p.school_id"
        + (" WHERE p.school_id=?" if scope else "") + " ORDER BY s.name, p.display_name",
        (scope,) if scope else ()).fetchall()
    out = []
    for r in rows:
        out.append({
            "id": r["id"], "username": r["username"], "display_name": r["display_name"],
            "created_at": r["created_at"], "school_id": r["school_id"], "school_name": r["school_name"] or "",
            "test_count": conn.execute("SELECT COUNT(*) FROM viva_events WHERE professor_id=?", (r["id"],)).fetchone()[0],
        })
    conn.close()
    return out


@router.post("/teachers")
async def create_teacher(token: str, req: AccountRequest):
    a = _auth(token)
    sid = _target_school(a, req.school_id)
    _check_password(req.password)
    if not req.display_name.strip():
        raise HTTPException(400, "Enter the teacher's name.")
    conn = get_conn()
    username = _check_username(conn, req.username)
    tid = f"prof_{uuid.uuid4().hex[:10]}"
    conn.execute("INSERT INTO professors (id, username, password_hash, display_name, school_id, created_at) "
                 "VALUES (?,?,?,?,?,?)",
                 (tid, username, _hash(req.password), req.display_name.strip(), sid, datetime.utcnow().isoformat()))
    conn.commit()
    conn.close()
    return {"id": tid, "username": username}


@router.post("/teachers/{teacher_id}/password")
async def reset_teacher_password(teacher_id: str, token: str, req: PasswordReset):
    a = _auth(token)
    _check_school(a, _teacher_school(teacher_id))
    _check_password(req.password)
    conn = get_conn()
    conn.execute("UPDATE professors SET password_hash=? WHERE id=?", (_hash(req.password), teacher_id))
    conn.commit()
    conn.close()
    return {"ok": True}


@router.delete("/teachers/{teacher_id}")
async def delete_teacher(teacher_id: str, token: str):
    a = _auth(token)
    _check_school(a, _teacher_school(teacher_id))
    conn = get_conn()
    tests = conn.execute("SELECT COUNT(*) FROM viva_events WHERE professor_id=?", (teacher_id,)).fetchone()[0]
    if tests:
        conn.close()
        raise HTTPException(409, f"This teacher still has {tests} test(s). They must delete those before the account can be removed.")
    conn.execute("DELETE FROM professors WHERE id=?", (teacher_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


# ═══════════════════════════════════════════════════════════
#  STUDENTS  (they join themselves with roll number + name; admins view and tidy up)
# ═══════════════════════════════════════════════════════════

@router.get("/students")
async def list_students(token: str, school_id: Optional[str] = None):
    a = _auth(token)
    scope = _scope(a, school_id)
    conn = get_conn()
    rows = conn.execute(
        """SELECT s.id, s.roll_number, s.name, s.created_at, s.school_id, sc.name AS school_name,
                  (SELECT COUNT(*) FROM marks m WHERE m.student_id = s.id) AS tests_taken
           FROM students s LEFT JOIN schools sc ON sc.id = s.school_id"""
        + (" WHERE s.school_id=?" if scope else "") + " ORDER BY sc.name, s.roll_number",
        (scope,) if scope else ()).fetchall()
    conn.close()
    return [{**dict(r), "school_name": r["school_name"] or ""} for r in rows]


@router.delete("/students/{student_id}")
async def delete_student(student_id: str, token: str):
    a = _auth(token)
    conn = get_conn()
    s = conn.execute("SELECT school_id FROM students WHERE id=?", (student_id,)).fetchone()
    if not s:
        conn.close()
        raise HTTPException(404, "Student not found")
    _check_school(a, s["school_id"])
    taken = conn.execute("SELECT COUNT(*) FROM viva_sessions WHERE student_id=?", (student_id,)).fetchone()[0]
    if taken:
        conn.close()
        raise HTTPException(409, "This student has test attempts on record, so they can't be removed.")
    conn.execute("DELETE FROM students WHERE id=?", (student_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


# ═══════════════════════════════════════════════════════════
#  TEST RESULTS  (every teacher's tests in scope, read-only)
# ═══════════════════════════════════════════════════════════

def _event(a: dict, event_id: str):
    conn = get_conn()
    e = conn.execute("SELECT e.*, p.school_id AS school_id FROM viva_events e "
                     "LEFT JOIN professors p ON p.id = e.professor_id WHERE e.id=?", (event_id,)).fetchone()
    conn.close()
    if not e:
        raise HTTPException(404, "Test not found")
    _check_school(a, e["school_id"])
    return e


@router.get("/tests")
async def list_tests(token: str, school_id: Optional[str] = None):
    from .professor import _event_marks, _types_of, mode_of
    a = _auth(token)
    scope = _scope(a, school_id)
    conn = get_conn()
    events = conn.execute(
        """SELECT e.*, p.display_name AS teacher_name, p.username AS teacher_username,
                  p.school_id AS school_id, s.name AS school_name
           FROM viva_events e
           LEFT JOIN professors p ON p.id = e.professor_id
           LEFT JOIN schools s ON s.id = p.school_id"""
        + (" WHERE p.school_id=?" if scope else "") + " ORDER BY e.created_at DESC",
        (scope,) if scope else ()).fetchall()
    out = []
    for e in events:
        type_marks, total_marks = _event_marks(e)
        scores = [r[0] for r in conn.execute(
            """SELECT m.total FROM marks m JOIN viva_sessions s ON s.id = m.session_id
               WHERE s.event_id=? AND m.total IS NOT NULL""", (e["id"],)).fetchall()]
        avg = round(sum(float(x) for x in scores) / len(scores) / float(total_marks) * 100) if scores and total_marks else None
        out.append({
            "event_id": e["id"], "title": e["title"], "event_date": e["event_date"], "created_at": e["created_at"],
            "teacher_name": e["teacher_name"] or "—", "teacher_username": e["teacher_username"],
            "school_id": e["school_id"], "school_name": e["school_name"] or "",
            "content_name": content_library.content_names(conn, e),
            "num_questions": e["num_questions"] or 0, "question_types": _types_of(e),
            "type_marks": type_marks, "total_marks": total_marks,
            "mode": mode_of(e),
            "roster_count": conn.execute("SELECT COUNT(*) FROM event_students WHERE event_id=?", (e["id"],)).fetchone()[0],
            "completed": len(scores),
            "average_pct": avg,
        })
    conn.close()
    return out


@router.get("/tests/{event_id}/results")
async def test_results(event_id: str, token: str):
    from .professor import event_results
    a = _auth(token)
    return event_results(_event(a, event_id))


@router.get("/tests/{event_id}/export")
async def test_export(event_id: str, token: str):
    from .professor import export_event
    a = _auth(token)
    return export_event(_event(a, event_id))
