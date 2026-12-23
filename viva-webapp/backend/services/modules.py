"""
Modules: the chapters of a library document, exactly as the document divides itself.

A module is what teachers tick for a test and students tick for preparation. Its text is the
document's own text for those pages; nothing is rewritten. Each school has its own copy of a
library item, so `available` (may students use it?) is set per school, by its teachers.

`bank_key` names the module's study material (services/question_bank.py). It comes from the file's
contents, so every school's copy of the same book shares one set, made once.
"""
import hashlib, logging, re, uuid
from datetime import datetime
from pathlib import Path

from ..database.db import get_conn

log = logging.getLogger(__name__)

MIN_CHARS = 150                       # less than this is a divider or a picture, not a chapter
_WORDS = r"(?:lesson|chapter|unit|module)"
# "Lesson" and its number, on one line or split over two (as PDF text often is). A workbook's
# "Lesson - 4" is an exercise heading, so a dash is not accepted.
_MARK = re.compile(rf"(?im)^[ \t]*({_WORDS})[ \t]*\n?[ \t]*(\d{{1,2}})[ \t]*(?:[:.][ \t]*(\S.*))?$")
_END = re.compile(r"(?i)^\s*(?:\d+\s*)?(workbook|glossary|bibliography|references|index|answer key)\b\W*$")


def _pdf_pages(path: str) -> list[tuple[str, list]]:
    """(text, [(font size, line)]) for each page."""
    from pypdf import PdfReader
    out = []
    for page in PdfReader(path).pages:
        runs = []

        def visit(text, cm, tm, font, size, runs=runs):
            if text and text.strip():
                runs.append((round(abs(size * (tm[3] or tm[0]) * (cm[3] or 1)), 1), text))
        out.append((page.extract_text(visitor_text=visit) or "", runs))
    return out


def _title(runs: list, text: str) -> str:
    """The page's heading: its largest words, leaving out the marker and page numbers."""
    words = [(s, re.sub(r"\s+", " ", t).strip()) for s, t in runs]
    words = [(s, t) for s, t in words if re.search(r"[A-Za-z]", t) and not re.fullmatch(rf"(?i){_WORDS}\s*\d*", t)]
    if not words:
        return ""
    # The largest text can be the notes themselves (S R G M): a heading has a real word in it
    top = max((s for s, t in words if re.search(r"[A-Za-z]{4}", t)), default=0)
    title = ""
    for s, t in words:                         # the first run of heading-sized text; there can be sub-headings below
        if top * 0.97 <= s <= top * 1.03:
            title += " " + t
        elif re.search(r"[A-Za-z]{4}", title):
            break
    return re.sub(r"\s+([,.:;)])", r"\1", re.sub(r"\s+", " ", title)).strip(" .:-")[:120]


def split_pdf(path: str) -> list[dict]:
    pages = _pdf_pages(path)
    starts, end, extra = [], len(pages), None
    for i, (text, runs) in enumerate(pages):
        first = next((l for l in text.splitlines() if re.search(r"[A-Za-z]", l)), "")
        m = _END.match(first)
        if m and starts:                       # the lessons are over
            if m.group(1).lower() == "glossary":
                extra = i
            end = min(end, i)
            continue
        if i >= end:
            continue
        m = _MARK.search(text)
        if m and (not starts or int(m.group(2)) > starts[-1][1]):
            starts.append((i, int(m.group(2)), m.group(1).capitalize(), (m.group(3) or "").strip() or _title(runs, text)))
    if len(starts) < 2:
        return []

    def body(a, b):
        return "\n".join(re.sub(r"^\s*\d{1,3}\s*\n", "", pages[i][0]) for i in range(a, b)).strip()
    out = []
    for k, (i, n, word, title) in enumerate(starts):
        stop = starts[k + 1][0] if k + 1 < len(starts) else end
        out.append({"label": f"{word} {n}", "title": title or f"{word} {n}", "page_from": i + 1, "page_to": stop, "text": body(i, stop)})
    if extra is not None:
        stop = extra + 1
        while stop < len(pages) and len(pages[stop][0]) > MIN_CHARS:
            stop += 1
        out.append({"label": "Glossary", "title": "Word meanings", "page_from": extra + 1, "page_to": stop, "text": body(extra, stop)})
    return out


def split_text(text: str) -> list[dict]:
    """Documents with no pages: "Chapter 2" lines, or else the top level of # headings."""
    heads = [(m.start(), f"{m.group(1).capitalize()} {m.group(2)}", (m.group(3) or "").strip()) for m in _MARK.finditer(text)]
    if len(heads) < 2:
        for level in ("#", "##"):
            heads = [(m.start(), "", m.group(1).strip()) for m in re.finditer(rf"(?m)^{level}[ \t]+(.+)$", text)]
            if len(heads) >= 2:
                break
    if len(heads) < 2:
        return []
    out = []
    for k, (at, label, title) in enumerate(heads):
        body = text[at:heads[k + 1][0] if k + 1 < len(heads) else len(text)].strip()
        out.append({"label": label or f"Part {k + 1}", "title": title or label, "page_from": None, "page_to": None, "text": body})
    return out


def split_document(path: str, filename: str, fallback_text: str = "") -> list[dict]:
    """The document's chapters. One module with everything when it isn't divided into chapters."""
    from .okf_pipeline import extract_text
    parts, text = [], ""
    try:
        if Path(filename).suffix.lower() == ".pdf":
            parts = split_pdf(path)
        if not parts:
            text = extract_text(path, filename)
            parts = split_text(text)
    except Exception as e:
        log.warning("Could not divide %s into chapters: %s", filename, e)
    parts = [p for p in parts if len(p["text"]) >= MIN_CHARS]
    if not parts:                              # a scanned book has no text of its own: use its notes
        text = text if len(text.strip()) >= MIN_CHARS else fallback_text
        parts = [{"label": "Whole document", "title": Path(filename).stem.replace("_", " "), "page_from": None, "page_to": None,
                  "text": text.strip()}] if text.strip() else []
    return parts


def build(upload) -> int:
    """Divide one library item into modules (once). Returns how many it has."""
    from .prep_service import _load_source_text
    conn = get_conn()
    try:
        n = conn.execute("SELECT COUNT(*) FROM content_modules WHERE upload_id=?", (upload["id"],)).fetchone()[0]
        if n:
            return n
        path = upload["upload_path"]
        if not path or not Path(path).exists():
            log.warning("No file to divide into modules for %s", upload["id"])
            return 0
        file_key = hashlib.sha256(Path(path).read_bytes()).hexdigest()[:20]
        # Every school has its own copy of the same book: divide the first, reuse that for the rest
        twin = conn.execute("SELECT upload_id FROM content_modules WHERE bank_key=? LIMIT 1", (f"{file_key}:0",)).fetchone()
        parts = [{**dict(m), "text": m["body"]} for m in of_upload(conn, twin["upload_id"])] if twin else \
            split_document(path, upload["filename"] or path, _load_source_text(dict(upload)))
        now = datetime.utcnow().isoformat()
        for i, p in enumerate(parts):
            conn.execute("""INSERT INTO content_modules (id, upload_id, position, label, title, page_from, page_to, body, bank_key, available, updated_at)
                            VALUES (?,?,?,?,?,?,?,?,?,TRUE,?) ON CONFLICT (upload_id, position) DO NOTHING""",
                         (str(uuid.uuid4()), upload["id"], i, p["label"], p["title"], p["page_from"], p["page_to"], p["text"],
                          f"{file_key}:{i}", now))
        conn.commit()
        return len(parts)
    finally:
        conn.close()


def of_upload(conn, upload_id: str, only_available: bool = False) -> list:
    return conn.execute("SELECT * FROM content_modules WHERE upload_id=?" + (" AND available" if only_available else "")
                        + " ORDER BY position", (upload_id,)).fetchall()


def name(m) -> str:
    return m["title"] if m["title"].lower() == m["label"].lower() else f"{m['label']} · {m['title']}"


def public(m) -> dict:
    return {"id": m["id"], "label": m["label"], "title": m["title"], "page_from": m["page_from"], "page_to": m["page_to"],
            "available": bool(m["available"])}
