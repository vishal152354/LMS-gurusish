"""
Study material for each module: flashcards, questions with answers, and practice questions.

Made once per chapter (keyed by the book's contents, so schools share it) as soon as a document is
ready, never while someone waits for it. seed/coursebook_bank.json holds the material for the
Music Temple Coursebook, so a new server has it at once.
"""
import asyncio, json, logging, re, time, uuid
from datetime import datetime
from pathlib import Path

from ..database.db import get_conn
from . import modules, question_gen
from .hermes_client import hermes_client

log = logging.getLogger(__name__)

SEED = Path(__file__).parent / "seed" / "coursebook_bank.json"
PART_CHARS, MAX_PARTS = 8000, 4
RETRY_AFTER = 600                     # seconds before a failed module is tried again by itself

_queue: list[str] = []                # bank keys waiting, in order
_worker: asyncio.Task | None = None
_current: str | None = None
_failed_at: dict[str, float] = {}
_paused = {"until": 0.0}              # no requests before this time (daily limit reached)

SYSTEM = (
    "You write study material for school students. Use ONLY facts stated in the source. "
    "Ask about the subject itself, never about the document, its lessons, pages, illustrations, tables or QR codes. "
    "Exercises inside the source (true/false, fill in, match, 'answer the following') may be wrong or unanswered: "
    "never treat them as facts. Reply with a single JSON object and nothing else."
)
PROMPT = """From this source write {cards} flashcards, {qa} question-and-answer pairs, {mcq} multiple-choice questions, {fill_blank} fill-in-the-blank questions and {match} match-the-following questions.
- flashcards: one small fact each. question: short. answer: one short sentence. tip: a memory aid or related fact FROM THE SOURCE, or "".
- qa: questions a teacher could ask aloud, needing 2 to 4 sentences. answer: a complete model answer using only the source.
- topic: 1 to 4 words.
- mcq: exactly 4 short, distinct options, one correct (correct_index 0-3). explanation: one sentence.
- fill_blank: sentence: one full sentence of 8 to 25 words stating a fact. answer: a key term of 1 to 3 words that appears in the sentence exactly once. alternatives: other accepted forms, or [].
- match: 4 short terms in left, and their matches in the same order in right.
- Within each kind, every item must be about a different fact. Fewer items is better than repeating or guessing.
Return ONLY this JSON:
{{"flashcards":[{{"topic":"","question":"","answer":"","tip":""}}],"qa":[{{"topic":"","question":"","answer":""}}],"mcq":[{{"question":"","options":["","","",""],"correct_index":0,"explanation":""}}],"fill_blank":[{{"sentence":"","answer":"","alternatives":[],"explanation":""}}],"match":[{{"question":"","left":[],"right":[],"explanation":""}}]}}

SOURCE ({name}):
{text}"""


class DailyLimit(RuntimeError):
    """The AI account has no requests left today."""


def _now() -> str:
    return datetime.utcnow().isoformat()


def _clamp(n, lo, hi) -> int:
    return max(lo, min(hi, round(n)))


# ── making it ─────────────────────────────────────────────────

def _pair(o, *extra) -> dict | None:
    if not isinstance(o, dict):
        return None
    c = question_gen._clean
    q, a = c(o.get("question")), c(o.get("answer"))
    if len(q) < 8 or len(a) < 2 or question_gen._is_meta(q, a) or re.search(r"\b(illustration|QR code|table \d|page \d|this lesson)\b", f"{q} {a}", re.I):
        return None
    return {"id": uuid.uuid4().hex[:12], "topic": c(o.get("topic"))[:60] or "General", "question": q, "answer": a,
            **{k: c(o.get(k)) for k in extra}}


def _distinct(items: list) -> list:
    out, seen = [], []
    for it in items:
        words = question_gen._words(f"{it['question']} {it['answer']}")
        if any(question_gen._jaccard(words, s) >= 0.6 for s in seen):
            continue
        seen.append(words)
        out.append(it)
    return out


async def _ask(name: str, text: str) -> dict:
    """One request for everything about one part of a module; a second, slower one if it can't be used."""
    n = len(text)
    want = {"cards": _clamp(n / 220, 4, 14), "qa": _clamp(n / 450, 3, 8), "mcq": _clamp(n / 300, 4, 10),
            "fill_blank": _clamp(n / 500, 3, 6), "match": _clamp(n / 1500, 1, 3)}
    why = None
    for attempt in range(2):
        try:
            reply, _ = await hermes_client._hermes_api(
                PROMPT.format(**want, name=name, text=text), system=SYSTEM,
                max_tokens=9000 if attempt == 0 else 14000, timeout=240, fast=attempt == 0)
            data = json.loads(re.search(r"\{[\s\S]+\}", reply).group())
            cards = [x for x in (_pair(o, "tip") for o in data.get("flashcards") or []) if x]
            questions = [q for t in question_gen.TYPES for o in data.get(t) or [] if isinstance(o, dict) and (q := question_gen.VALIDATE[t](o))]
            if cards and questions:
                return {"flashcards": cards, "qa": [x for x in (_pair(o) for o in data.get("qa") or []) if x], "questions": questions}
            why = "nothing usable came back"
        except Exception as e:
            if "per-day" in str(e) or "daily" in str(e).lower():
                raise DailyLimit("The AI service has reached its daily limit.") from e
            why = e
            await asyncio.sleep(5)
        log.warning("study material for %s, attempt %d: %s", name, attempt + 1, why)
    raise RuntimeError(f"The AI model didn't return usable study material ({why}).")


def _split(text: str) -> list[str]:
    parts, cur = [], ""
    for line in text.splitlines(keepends=True):
        if len(cur) + len(line) > PART_CHARS and cur:
            parts.append(cur)
            cur = ""
        cur += line
    return (parts + [cur] if cur.strip() else parts)[:MAX_PARTS]


async def generate(name: str, text: str) -> dict:
    parts = [await _ask(name, p) for p in _split(text)]
    questions, seen = [], []
    for q in (q for p in parts for q in p["questions"]):
        fp = question_gen._fingerprint(q)
        if not any(question_gen.is_repeat(fp, s) for s in seen):
            seen.append(fp)
            questions.append({"id": uuid.uuid4().hex[:12], **q})
    return {"flashcards": _distinct([c for p in parts for c in p["flashcards"]]),
            "qa": _distinct([c for p in parts for c in p["qa"]]), "questions": questions}


def source_of(chapters: list[tuple[str, str]]) -> str:
    """Chapters as headed notes of a size question_gen can share out between its batches."""
    return "\n\n".join(f"=== {name} ===\n{part.strip()}" for name, text in chapters for part in _split(text))


def _save(key: str, **f):
    f["updated_at"] = _now()
    conn = get_conn()
    conn.execute("INSERT INTO module_bank (bank_key) VALUES (?) ON CONFLICT (bank_key) DO NOTHING", (key,))
    conn.execute(f"UPDATE module_bank SET {', '.join(f'{k}=?' for k in f)} WHERE bank_key=?", (*f.values(), key))
    conn.commit()
    conn.close()


async def _work():
    global _current, _worker
    while _queue:
        key = _current = _queue.pop(0)
        try:
            conn = get_conn()
            m = conn.execute("SELECT label, title, body FROM content_modules WHERE bank_key=? LIMIT 1", (key,)).fetchone()
            conn.close()
            if not m:
                continue
            _save(key, status="generating", error=None)
            items = await generate(modules.name(m), m["body"])
            _save(key, status="ready", items=json.dumps(items, ensure_ascii=False), error=None)
            _failed_at.pop(key, None)
            log.info("study material ready: %s", modules.name(m))
        except DailyLimit as e:
            # Nothing else will work until tomorrow either: leave the rest for later
            log.warning("study material paused: %s", e)
            _queue.clear()
            _save(key, status="failed", error=str(e))
            _paused["until"] = time.time() + 3600
        except Exception as e:
            log.exception("study material failed for %s", key)
            _failed_at[key] = time.time()
            try:
                _save(key, status="failed", error=str(e)[:200])
            except Exception:
                pass
        finally:
            _current = None
    _worker = None


def ensure(keys, retry: bool = False):
    """Queue whatever isn't made yet. Needs a running event loop."""
    global _worker
    keys = [k for k in dict.fromkeys(keys) if k != _current and k not in _queue]
    if not keys or (not retry and time.time() < _paused["until"]):
        return
    have = load(keys)
    for k in keys:
        if have[k]["status"] == "ready" or (not retry and time.time() - _failed_at.get(k, 0) < RETRY_AFTER):
            continue
        _queue.append(k)
    if _queue and _worker is None:
        _worker = asyncio.create_task(_work())


# ── reading it ────────────────────────────────────────────────

EMPTY = {"flashcards": [], "qa": [], "questions": []}


def load(keys) -> dict:
    """{bank_key: {"status", "items"}} for every key asked for."""
    keys = list(dict.fromkeys(keys))
    out = {k: {"status": "pending", "items": EMPTY} for k in keys}
    if not keys:
        return out
    conn = get_conn()
    rows = conn.execute(f"SELECT * FROM module_bank WHERE bank_key IN ({','.join('?' * len(keys))})", tuple(keys)).fetchall()
    conn.close()
    for r in rows:
        st = r["status"]
        if st == "generating" and r["bank_key"] != _current:
            st = "pending"                     # the server restarted part-way
        out[r["bank_key"]] = {"status": st, "items": json.loads(r["items"]) if r["items"] else EMPTY}
    return out


def summary(bank: dict) -> dict:
    """What the pages show about one module's material."""
    return {"status": bank["status"], "counts": {k: len(bank["items"][k]) for k in EMPTY}}


def _prepare() -> list:
    """Modules for every ready library item, the bundled coursebook material, then whatever is still missing."""
    conn = get_conn()
    uploads = conn.execute("SELECT * FROM uploads WHERE is_library=TRUE AND okf_ready=TRUE").fetchall()
    conn.close()
    for u in uploads:
        try:
            modules.build(u)
        except Exception:
            log.exception("could not divide %s into modules", u["id"])
    if SEED.exists():
        seed = json.loads(SEED.read_text(encoding="utf-8"))
        have = load(seed)
        for key, items in seed.items():
            if have[key]["status"] != "ready":
                _save(key, status="ready", items=json.dumps(items, ensure_ascii=False), error=None)
    conn = get_conn()
    keys = [r["bank_key"] for r in conn.execute("SELECT bank_key FROM content_modules ORDER BY upload_id, position").fetchall()]
    conn.close()
    return keys


async def startup():
    """In the background, so a restart isn't held up while a book is divided for the first time."""
    try:
        ensure(await asyncio.to_thread(_prepare))
    except Exception:
        log.exception("preparing the study material at start-up")
