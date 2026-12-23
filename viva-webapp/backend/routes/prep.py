"""
Preparation: students study the course book's modules whenever they like, with no test set up by a
teacher. Everything a student's school has in its library is here as soon as it's ready, except the
modules a teacher has switched off (PUT /professor/content/{id}/modules).

Three ways to study the modules they tick: flashcards, a question bank with answers, and a practice
test that marks each answer straight away. Practice isn't a test: nothing here touches marks or results.
"""
import json, random
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..database.db import get_conn
from ..services import modules, question_bank, question_gen

router = APIRouter(prefix="/student/prep", tags=["prep"])

PRACTICE_MAX = 30
PROGRESS = "practice"


def _student(conn, student_id: str):
    s = conn.execute("SELECT id, school_id FROM students WHERE id=?", ((student_id or "").strip().upper(),)).fetchone()
    if not s:
        raise HTTPException(404, "Student not found")
    return s


def _uploads(conn, student) -> list:
    return conn.execute("SELECT * FROM uploads WHERE is_library=TRUE AND okf_ready=TRUE AND school_id=? ORDER BY uploaded_at",
                        (student["school_id"],)).fetchall()


def _chosen(conn, student, module_ids: list) -> list:
    """The chosen modules, in book order. Refuses any that this student may not use."""
    ids = list(dict.fromkeys(module_ids))
    if not ids:
        raise HTTPException(400, "Tick at least one module.")
    if len(ids) > 100:
        raise HTTPException(400, "That's too many modules at once.")
    rows = conn.execute(f"""SELECT m.*, COALESCE(u.display_name, u.filename) AS book FROM content_modules m JOIN uploads u ON u.id = m.upload_id
                            WHERE m.id IN ({','.join('?' * len(ids))}) AND m.available AND u.is_library=TRUE AND u.okf_ready=TRUE AND u.school_id=?
                            ORDER BY u.uploaded_at, m.position""", (*ids, student["school_id"])).fetchall()
    if len(rows) != len(ids):
        raise HTTPException(403, "One of those modules isn't available any more. Refresh the page.")
    return rows


def _progress(conn, student_id: str, upload_id: str) -> dict:
    r = conn.execute("SELECT state FROM prep_progress WHERE student_id=? AND upload_id=? AND kind=?",
                     (student_id, upload_id, PROGRESS)).fetchone()
    try:
        return json.loads(r["state"]) if r and r["state"] else {}
    except ValueError:
        return {}


@router.get("/library")
async def library(student_id: str):
    """Every book this student can prepare from, with its modules."""
    conn = get_conn()
    try:
        student = _student(conn, student_id)
        uploads = _uploads(conn, student)
        found = [(u, modules.of_upload(conn, u["id"], only_available=True), _progress(conn, student["id"], u["id"])) for u in uploads]
    finally:
        conn.close()
    keys = [m["bank_key"] for _, ms, _ in found for m in ms]
    question_bank.ensure(keys)
    bank = question_bank.load(keys)
    return {"books": [{
        "upload_id": u["id"], "title": u["display_name"] or u["filename"],
        "modules": [{**modules.public(m), **question_bank.summary(bank[m["bank_key"]]), "practice": prog.get(m["id"])} for m in ms],
    } for u, ms, prog in found if ms]}


class Chosen(BaseModel):
    student_id: str
    module_ids: list[str] = Field(max_length=100)


@router.post("/material")
async def material(req: Chosen):
    """Flashcards and the question bank (with answers) for the chosen modules."""
    conn = get_conn()
    try:
        ms = _chosen(conn, _student(conn, req.student_id), req.module_ids)
    finally:
        conn.close()
    question_bank.ensure([m["bank_key"] for m in ms])
    bank = question_bank.load([m["bank_key"] for m in ms])
    return {"modules": [{"id": m["id"], "name": modules.name(m), "book": m["book"], "status": bank[m["bank_key"]]["status"],
                         **bank[m["bank_key"]]["items"]} for m in ms]}


class PracticeStart(Chosen):
    count: int = 10


@router.post("/practice")
async def practice(req: PracticeStart):
    """A practice test: questions picked at random from the chosen modules, spread evenly across them."""
    conn = get_conn()
    try:
        ms = _chosen(conn, _student(conn, req.student_id), req.module_ids)
    finally:
        conn.close()
    bank = question_bank.load([m["bank_key"] for m in ms])
    piles = [(m, random.sample(q, len(q))) for m in ms if (q := bank[m["bank_key"]]["items"]["questions"])]
    if not piles:
        raise HTTPException(409, "These modules are still being prepared. Try again in a few minutes.")
    random.shuffle(piles)
    picked, want = [], max(1, min(PRACTICE_MAX, req.count))
    while len(picked) < want and any(p for _, p in piles):
        for m, p in piles:
            if p and len(picked) < want:
                picked.append((m, p.pop()))
    random.shuffle(picked)
    out = []
    for m, q in picked:
        order = random.sample(range(len(q["right"])), len(q["right"])) if question_gen.qtype(q) == "match" else None
        out.append({"id": q["id"], "module_id": m["id"], "module": modules.name(m), "right_order": order,
                    **question_gen.public_view(q, order)})
    return {"questions": out}


class Check(BaseModel):
    student_id: str
    module_id: str
    question_id: str
    answer_text: Optional[str] = None
    match: Optional[list] = None
    right_order: Optional[list[int]] = None


@router.post("/practice/check")
async def check(req: Check):
    """Mark one practice answer (out of 1) and say why."""
    from .viva import _LETTERS, _parse_selection
    conn = get_conn()
    try:
        m = _chosen(conn, _student(conn, req.student_id), [req.module_id])[0]
    finally:
        conn.close()
    q = next((q for q in question_bank.load([m["bank_key"]])[m["bank_key"]]["items"]["questions"] if q["id"] == req.question_id), None)
    if not q:
        raise HTTPException(404, "That question has changed. Start a new practice test.")
    if question_gen.qtype(q) == "match" and sorted(req.right_order or []) != list(range(len(q["right"]))):
        raise HTTPException(400, "The answer couldn't be read. Start a new practice test.")
    return question_gen.mark(q, text=req.answer_text, match=req.match, right_order=req.right_order, mpq=1,
                             letters=_LETTERS, parse_selection=_parse_selection)


class Score(BaseModel):
    module_id: str
    correct: float = Field(ge=0, le=PRACTICE_MAX)
    total: int = Field(ge=1, le=PRACTICE_MAX)


class Finished(BaseModel):
    student_id: str
    scores: list[Score] = Field(max_length=PRACTICE_MAX)


@router.post("/practice/finish")
async def finish(req: Finished):
    """Remember how the practice went, module by module, for the student's own page."""
    conn = get_conn()
    try:
        student = _student(conn, req.student_id)
        by_id = {m["id"]: m for m in _chosen(conn, student, [s.module_id for s in req.scores])}
        now = datetime.utcnow().isoformat()
        for uid in {m["upload_id"] for m in by_id.values()}:
            state = _progress(conn, student["id"], uid)
            for s in req.scores:
                if by_id[s.module_id]["upload_id"] != uid:
                    continue
                pct = round(100 * min(s.correct, s.total) / s.total)
                was = state.get(s.module_id) or {}
                state[s.module_id] = {"last": pct, "best": max(pct, was.get("best", 0)), "times": was.get("times", 0) + 1, "at": now}
            conn.execute("""INSERT INTO prep_progress (student_id, upload_id, kind, state, updated_at) VALUES (?,?,?,?,?)
                            ON CONFLICT (student_id, upload_id, kind) DO UPDATE SET state=excluded.state, updated_at=excluded.updated_at""",
                         (student["id"], uid, PROGRESS, json.dumps(state), now))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}
