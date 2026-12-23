"""
The content library: documents the admin uploads for every teacher to build tests from.

Teachers can only read the library; uploading, renaming and deleting are admin actions.
A test can draw on several library items (viva_events.upload_ids, JSON list; upload_id
keeps the first one for older code paths).
"""
import json, logging, os, re, shutil, uuid
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException

from ..database.db import get_conn
from . import modules, question_bank
from .hermes_client import hermes_client
from .okf_pipeline import run_pipeline, get_pipeline_status, _pipeline_state, _set_status

log = logging.getLogger(__name__)

UPLOADS_DIR = Path(os.path.expanduser("~/viva-webapp/data/professor-uploads"))
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


def _safe(filename: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]", "_", filename)


def store_upload(owner_id: str, owner_name: str, filename: str, raw: bytes, background_tasks,
                 school_id: str | None = None) -> dict:
    """Save a document into the library and start building its knowledge graph."""
    ts = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    safe_fn = _safe(filename)
    upload_id = f"{ts}_{safe_fn}"
    dest_dir = UPLOADS_DIR / owner_id / upload_id
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_path = dest_dir / safe_fn
    dest_path.write_bytes(raw)

    conn = get_conn()
    conn.execute(
        """INSERT INTO uploads
           (id, student_id, professor_id, filename, upload_path,
            okf_bundle_path, graph_path, okf_ready, viva_completed, uploaded_at, display_name, is_library, school_id)
           VALUES (?,NULL,?,?,?,?,?,FALSE,FALSE,?,?,TRUE,?)""",
        (upload_id, owner_id, filename, str(dest_path), "", "", datetime.utcnow().isoformat(), filename, school_id),
    )
    conn.commit()
    conn.close()

    _start(upload_id, owner_id, owner_name, filename, dest_path, ts, background_tasks)
    return {"upload_id": upload_id, "filename": filename, "status_url": f"/student/pipeline/status/{upload_id}"}


def _start(upload_id, owner_id, owner_name, filename, dest_path, ts, background_tasks):
    """Build the knowledge graph in the background; any crash is shown as a failure, not endless 'Processing'."""
    _set_status(upload_id, 0, "Queued", 2, "Waiting to start")

    async def _run():
        try:
            result = await run_pipeline(owner_id, owner_name, filename, str(dest_path), ts, hermes_client, upload_id)
        except Exception as e:
            log.exception("content pipeline failed for %s", upload_id)
            _set_status(upload_id, 1, "Error", 0, str(e)[:200] if "daily limit" in str(e) else f"Processing failed: {str(e)[:160]}")
            return
        if result.get("ok"):
            c2 = get_conn()
            c2.execute("UPDATE uploads SET okf_bundle_path=?,graph_path=?,okf_ready=TRUE WHERE id=?",
                       (result["bundle_path"], result["graph_path"], upload_id))
            c2.commit()
            u = c2.execute("SELECT * FROM uploads WHERE id=?", (upload_id,)).fetchone()
            c2.close()
            # Divide it into modules and start on their flashcards and questions, before anyone asks for them
            try:
                modules.build(u)
                c3 = get_conn()
                keys = [m["bank_key"] for m in modules.of_upload(c3, upload_id)]
                c3.close()
                question_bank.ensure(keys)
            except Exception:
                log.exception("modules for %s", upload_id)
        elif get_pipeline_status(upload_id).get("step_name") != "Error":
            _set_status(upload_id, 1, "Error", 0, f"Processing failed: {result.get('error') or 'unknown error'}")

    background_tasks.add_task(_run)


def _failed(upload_id: str) -> tuple[bool, str]:
    """Not ready and not running: the last attempt failed, or the server restarted mid-way."""
    st = _pipeline_state.get(upload_id)
    if st is None:
        return True, "Processing was interrupted (the server restarted). Try again."
    if st.get("step_name") == "Error":
        return True, st.get("message") or "Processing failed."
    return False, ""


def retry_upload(upload_id: str, background_tasks) -> dict:
    conn = get_conn()
    u = conn.execute("SELECT * FROM uploads WHERE id=? AND is_library=TRUE", (upload_id,)).fetchone()
    conn.close()
    if not u:
        raise HTTPException(404, "Content not found")
    if u["okf_ready"]:
        return {"ok": True, "already_ready": True}
    if not _failed(upload_id)[0]:
        return {"ok": True, "running": True}
    path = Path(u["upload_path"])
    if not path.exists():
        raise HTTPException(410, "The original file is missing — delete this item and upload it again.")
    ts = upload_id.split("_")[0] + "_" + upload_id.split("_")[1]
    _start(upload_id, u["professor_id"], "Administrator", u["filename"], path, ts, background_tasks)
    return {"ok": True}


def list_library(school_id: str | list | None = None) -> list:
    """Library items of one school, of a list of schools, or of every school (None)."""
    conn = get_conn()
    if isinstance(school_id, list):
        ids = school_id or ["\x00"]
        rows = conn.execute("SELECT u.*, s.name AS school_name FROM uploads u LEFT JOIN schools s ON s.id=u.school_id "
                            f"WHERE u.is_library=TRUE AND u.school_id IN ({','.join('?' * len(ids))}) "
                            "ORDER BY u.uploaded_at DESC", tuple(ids)).fetchall()
    elif school_id:
        rows = conn.execute("SELECT u.*, s.name AS school_name FROM uploads u LEFT JOIN schools s ON s.id=u.school_id "
                            "WHERE u.is_library=TRUE AND u.school_id=? ORDER BY u.uploaded_at DESC", (school_id,)).fetchall()
    else:
        rows = conn.execute("SELECT u.*, s.name AS school_name FROM uploads u LEFT JOIN schools s ON s.id=u.school_id "
                            "WHERE u.is_library=TRUE ORDER BY u.uploaded_at DESC").fetchall()
    usage = {}
    for e in conn.execute("SELECT upload_id, upload_ids FROM viva_events").fetchall():
        for uid in event_upload_ids(e):
            usage[uid] = usage.get(uid, 0) + 1
    chapters = {u["id"]: modules.of_upload(conn, u["id"]) for u in rows}
    conn.close()
    bank = question_bank.load([m["bank_key"] for ms in chapters.values() for m in ms])
    out = []
    for u in rows:
        st = get_pipeline_status(u["id"])
        failed, why = (False, "") if u["okf_ready"] else _failed(u["id"])
        out.append({
            "upload_id": u["id"],
            "filename": u["filename"],
            "display_name": u["display_name"] or u["filename"],
            "okf_ready": bool(u["okf_ready"]),
            "uploaded_at": u["uploaded_at"],
            "step": st.get("step", 0),
            "percentage": st.get("percentage", 0),
            "label": why or st.get("message", ""),
            "failed": failed,
            "test_count": usage.get(u["id"], 0),
            "school_id": u["school_id"],
            "school_name": u["school_name"] or "",
            "modules": [{**modules.public(m), **question_bank.summary(bank[m["bank_key"]])} for m in chapters[u["id"]]],
        })
    return out


def set_available(upload_id: str, available: dict) -> dict:
    """Which modules students may prepare from: {module id: true/false}."""
    conn = get_conn()
    try:
        mine = {m["id"] for m in modules.of_upload(conn, upload_id)}
        if not available or not set(available) <= mine:
            raise HTTPException(404, "Those modules aren't part of this content.")
        for mid, on in available.items():
            conn.execute("UPDATE content_modules SET available=?, updated_at=? WHERE id=?", (bool(on), datetime.utcnow().isoformat(), mid))
        conn.commit()
        return {"ok": True, "modules": [modules.public(m) for m in modules.of_upload(conn, upload_id)]}
    finally:
        conn.close()


def event_module_ids(e) -> list:
    """The modules a test covers; empty when it covers all of its content."""
    try:
        ids = json.loads(e["module_ids"]) if "module_ids" in e.keys() and e["module_ids"] else []
        return ids if isinstance(ids, list) else []
    except ValueError:
        return []


def event_modules(conn, e) -> list:
    """The module rows behind a test, in book order."""
    chosen = set(event_module_ids(e))
    out = []
    for uid in event_upload_ids(e):
        ms = modules.of_upload(conn, uid)
        out += [m for m in ms if m["id"] in chosen] or ms
    return out


def upload_school(upload_id: str) -> str | None:
    """The school a library item belongs to; 404 if it doesn't exist."""
    conn = get_conn()
    u = conn.execute("SELECT school_id FROM uploads WHERE id=? AND is_library=TRUE", (upload_id,)).fetchone()
    conn.close()
    if not u:
        raise HTTPException(404, "Content not found")
    return u["school_id"]


def library_uploads(conn, upload_ids: list, school_id: str | None = None) -> list:
    """The requested library items, in the order given; 404 if any is missing (or, with
    school_id, belongs to another school)."""
    out = []
    for uid in upload_ids:
        u = conn.execute("SELECT * FROM uploads WHERE id=? AND is_library=TRUE", (uid,)).fetchone()
        if not u or (school_id and u["school_id"] and u["school_id"] != school_id):
            raise HTTPException(404, "One of the chosen content items no longer exists.")
        out.append(u)
    return out


def event_upload_ids(e) -> list:
    try:
        if "upload_ids" in e.keys() and e["upload_ids"]:
            ids = json.loads(e["upload_ids"])
            if isinstance(ids, list) and ids:
                return ids
    except Exception:
        pass
    return [e["upload_id"]] if e["upload_id"] else []


def content_names(conn, e, with_modules: bool = True) -> str:
    names = []
    chosen = set(event_module_ids(e)) if with_modules else set()
    for uid in event_upload_ids(e):
        u = conn.execute("SELECT display_name, filename FROM uploads WHERE id=?", (uid,)).fetchone()
        if u:
            picked = [m["label"] for m in modules.of_upload(conn, uid) if m["id"] in chosen] if chosen else []
            names.append((u["display_name"] or u["filename"]) + (f" ({', '.join(picked)})" if picked else ""))
    return ", ".join(names)


def rename_upload(upload_id: str, display_name: str) -> dict:
    display_name = display_name.strip()
    if not display_name:
        raise HTTPException(400, "Display name cannot be empty")
    conn = get_conn()
    cur = conn.execute("UPDATE uploads SET display_name=? WHERE id=? AND is_library=TRUE", (display_name, upload_id))
    conn.commit()
    conn.close()
    if not cur.rowcount:
        raise HTTPException(404, "Content not found")
    return {"ok": True, "display_name": display_name}


def delete_upload(upload_id: str) -> dict:
    conn = get_conn()
    using = [e["title"] for e in conn.execute("SELECT title, upload_id, upload_ids FROM viva_events").fetchall()
             if upload_id in event_upload_ids(e)]
    if using:
        conn.close()
        raise HTTPException(400, f"This content is used by test(s): {', '.join(using)}. Those tests must be deleted first.")
    upload = conn.execute("SELECT * FROM uploads WHERE id=? AND is_library=TRUE", (upload_id,)).fetchone()
    if not upload:
        conn.close()
        raise HTTPException(404, "Content not found")
    conn.execute("DELETE FROM uploads WHERE id=?", (upload_id,))
    conn.execute("DELETE FROM content_modules WHERE upload_id=?", (upload_id,))
    conn.commit()
    conn.close()

    # Remove the files (best effort)
    for path, is_dir in ((upload["upload_path"] and os.path.dirname(upload["upload_path"]), True),
                         (upload["okf_bundle_path"], True)):
        try:
            if path and os.path.isdir(path):
                shutil.rmtree(path)
        except Exception as e:
            log.error("Failed to delete %s: %s", path, e)
    graph_path = upload["graph_path"]
    if graph_path:
        try:
            for p in (graph_path, graph_path.replace("knowledge-graph.json", "summary.txt")):
                if os.path.exists(p):
                    os.remove(p)
            parent = os.path.dirname(graph_path)
            if os.path.isdir(parent) and not os.listdir(parent):
                os.rmdir(parent)
        except Exception as e:
            log.error("Failed to delete graph files: %s", e)
    return {"ok": True}


COURSE_BOOK = "Music Temple Coursebook"


def add_course_book(conn, school_id: str):
    """Give a new school its own copy of the course book. The caller commits."""
    row = conn.execute("SELECT * FROM uploads WHERE is_library=TRUE AND okf_ready=TRUE AND display_name=? "
                       "ORDER BY uploaded_at LIMIT 1", (COURSE_BOOK,)).fetchone()
    if not row:
        log.warning("No course book to give %s", school_id)
        return
    book = dict(row)
    try:
        new_id = f"{datetime.utcnow():%Y%m%d_%H%M%S}_{school_id}_{_safe(book['filename'])}"
        up_dir, kg_dir = Path(book["upload_path"]).parent, Path(book["graph_path"]).parent
        new_up, new_kg = up_dir.parent / new_id, kg_dir.parent / new_id
        for src, dst in ((up_dir, new_up), (kg_dir, new_kg)):
            shutil.copytree(src, dst, dirs_exist_ok=True)
        book.update(id=new_id, school_id=school_id, upload_path=str(new_up / Path(book["upload_path"]).name),
                    graph_path=str(new_kg / Path(book["graph_path"]).name),
                    okf_bundle_path=str(new_kg / Path(book["okf_bundle_path"]).relative_to(kg_dir)))
    except (OSError, ValueError) as e:
        log.warning("Course book not copied to %s: %s", school_id, e)
        return
    conn.execute(f"INSERT INTO uploads ({','.join(book)}) VALUES ({','.join('?' * len(book))})", tuple(book.values()))
    now = datetime.utcnow().isoformat()
    for m in modules.of_upload(conn, row["id"]):
        m = {**dict(m), "id": str(uuid.uuid4()), "upload_id": new_id, "available": True, "updated_at": now}
        conn.execute(f"INSERT INTO content_modules ({','.join(m)}) VALUES ({','.join('?' * len(m))})", tuple(m.values()))
