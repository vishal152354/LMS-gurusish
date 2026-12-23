"""
A document's concept notes as plain text, and flashcards made before documents had modules.
New study material comes from question_bank.py.
"""
import json, re
from pathlib import Path

from ..database.db import get_conn


def _strip_note(md: str) -> str:
    """Body of an OKF concept note: drop frontmatter, related-concept links, key-point echo."""
    if md.startswith("---"):
        end = md.find("\n---", 3)
        if end != -1:
            md = md[end + 4:]
    md = re.split(r"\n##\s+(Related Concepts|Key Points)\b", md)[0]
    md = re.sub(r"[ \t]+", " ", md)
    md = re.sub(r"\n\s*\n+", "\n", md)
    return md.strip()


def _load_source_text(upload_row) -> str:
    bundle = upload_row["okf_bundle_path"]
    graph_path = upload_row["graph_path"]
    if not bundle or not Path(bundle).exists():
        return ""
    node_ids = []
    if graph_path and Path(graph_path).exists():
        try:
            node_ids = [n["id"] for n in json.loads(Path(graph_path).read_text()).get("nodes", [])]
        except Exception:
            node_ids = []
    if not node_ids:
        node_ids = [p.stem for p in sorted(Path(bundle).glob("*.md")) if p.stem not in ("index", "log")]
    parts = []
    for nid in node_ids:
        f = Path(bundle) / f"{nid}.md"
        if f.exists():
            body = _strip_note(f.read_text())
            if len(body) > 80:
                parts.append(body)
    return "\n\n".join(parts)


def load_items(upload_id: str) -> tuple[list, list]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT * FROM prep_items WHERE upload_id=? ORDER BY kind, position", (upload_id,)
    ).fetchall()
    conn.close()
    flashcards, mcqs = [], []
    for r in rows:
        base = {"id": r["id"], "subjectId": upload_id, "topic": r["topic"],
                "question": r["question"], "explanation": r["explanation"],
                "difficulty": r["difficulty"]}
        if r["kind"] == "flashcard":
            flashcards.append({**base, "answer": r["answer"]})
        else:
            mcqs.append({**base, "options": json.loads(r["options"] or "[]"),
                         "correctAnswer": r["correct_index"]})
    return flashcards, mcqs
