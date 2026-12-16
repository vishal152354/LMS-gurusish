"""
Fill the portal with demo schools so it looks lived-in.

    cd viva-webapp && ./venv/bin/python -m backend.database.seed_demo            # add the demo data
    cd viva-webapp && ./venv/bin/python -m backend.database.seed_demo --remove   # take it all out again
    cd viva-webapp && ./venv/bin/python -m backend.database.seed_demo --groups   # add the school group to older demo data

Creates 5 schools (three of them branches of Sunrise Public School, in one school group with
its own group admin), each with a school admin, teachers, ~45 students, a content library (with
knowledge graphs and flashcards, so guided tests and new tests work), several tests and
finished attempts marked by the app's own marking code. Every record it makes has an id
starting with "demo_" (students: roll numbers with the school's prefix), so --remove deletes
exactly the demo data and nothing else. Demo logins all use the password  demo1234.
No AI calls are made.
"""
import json, random, shutil, sys, uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parents[2] / ".env")

from .db import get_conn, init_db, _hash, IS_PG                       # noqa: E402
from .demo_content import SUBJECTS, TYPE_MARKS, WRONG_FILL            # noqa: E402
from ..services import question_gen                                   # noqa: E402

PASSWORD = "demo1234"
SESSIONS_ROOT = Path.home() / ".hermes/workspace/viva-sessions/demo"
UPLOADS_ROOT = Path.home() / "viva-webapp/data/professor-uploads/demo"
IST = timezone(timedelta(hours=5, minutes=30))

SCHOOLS = [
    {"key": "sps", "name": "Sunrise Public School", "code": "SPS", "city": "Chennai", "roll": "SPS26", "group": "sunrise",
     "admin": ("sps.admin", "Meena Krishnan"),
     "teachers": [("sps.anitha", "Anitha Raman"), ("sps.karthik", "Karthik Subramanian"), ("sps.farah", "Farah Siddiqui")],
     "subjects": ["electricity", "cell", "linear"]},
    {"key": "gva", "name": "Green Valley Academy", "code": "GVA", "city": "Bengaluru", "roll": "GVA26",
     "admin": ("gva.admin", "Ramesh Gowda"),
     "teachers": [("gva.divya", "Divya Hegde"), ("gva.arjun", "Arjun Rao"), ("gva.sneha", "Sneha Kulkarni")],
     "subjects": ["periodic", "dsa", "cell"]},
    {"key": "lis", "name": "Lakeview International School", "code": "LIS", "city": "Hyderabad", "roll": "LIS26",
     "admin": ("lis.admin", "Sameera Reddy"),
     "teachers": [("lis.vikram", "Vikram Naidu"), ("lis.pooja", "Pooja Varma"), ("lis.imran", "Imran Khan")],
     "subjects": ["dsa", "linear", "electricity", "periodic"]},
    # more branches of Sunrise Public School (the "sunrise" school group)
    {"key": "spc", "name": "Sunrise Public School, Coimbatore", "code": "SPSC", "city": "Coimbatore", "roll": "SPC26",
     "group": "sunrise", "admin": ("spc.admin", "Bharathi Selvam"),
     "teachers": [("spc.ravi", "Ravi Shankar"), ("spc.nandini", "Nandini Gopal")],
     "subjects": ["electricity", "linear"]},
    {"key": "spm", "name": "Sunrise Public School, Madurai", "code": "SPSM", "city": "Madurai", "roll": "SPM26",
     "group": "sunrise", "admin": ("spm.admin", "Murugan Pandian"),
     "teachers": [("spm.kavitha", "Kavitha Sundar"), ("spm.ashok", "Ashok Kannan")],
     "subjects": ["cell", "periodic"]},
]

# School groups: a group admin manages every branch in the group
GROUPS = [
    {"key": "sunrise", "name": "Sunrise Public School group", "code": "SUNRISE",
     "admin": ("sunrise.group", "Lakshmi Narayanan")},
]

FIRST = ["Aarav", "Aditi", "Akash", "Ananya", "Arjun", "Bhavya", "Chetan", "Deepika", "Dev", "Divya", "Farhan", "Gayathri",
         "Harish", "Ishaan", "Janani", "Kavya", "Keerthana", "Lakshmi", "Manoj", "Meera", "Mohammed", "Naveen", "Nikhil",
         "Nithya", "Pranav", "Priya", "Rahul", "Riya", "Rohan", "Sahana", "Sanjay", "Shreya", "Siddharth", "Sneha", "Suresh",
         "Tanvi", "Tarun", "Varun", "Vidya", "Vishnu", "Yamini", "Zara", "Abhinav", "Charu", "Gokul", "Hema", "Joel", "Kiran"]
LAST = ["Iyer", "Nair", "Reddy", "Sharma", "Menon", "Pillai", "Rao", "Gupta", "Krishnan", "Das", "Patel", "Joseph",
        "Kumar", "Shetty", "Varghese", "Bhat", "Chandra", "Mishra", "Prasad", "Thomas", "Balaji", "Ahmed", "Fernandes", "Naidu"]

TITLES = {
    "electricity": ["Unit Test 1 — Electricity", "Ohm's Law Practice", "Electricity Revision Quiz"],
    "cell": ["Cell Biology Quiz", "The Cell — Unit Test", "Organelles Practice"],
    "periodic": ["Periodic Table — Unit Test", "Classification of Elements Quiz", "Periodic Trends Practice"],
    "linear": ["Linear Equations — Unit Test", "Pair of Equations Practice", "Algebra Weekly Quiz"],
    "dsa": ["Data Structures — Unit Test", "Stacks and Queues Quiz", "Arrays and Lists Practice"],
}


def _ts(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def _slug(s: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ── content: notes → okf bundle + knowledge graph + flashcards ─────────────

def _write_content(conn, school: dict, subject: dict, school_id: str, admin_id: str, when: datetime) -> str:
    upload_id = f"demo_{school['key']}_{subject['key']}"
    filename = f"{subject['title']}.md"
    base = SESSIONS_ROOT / upload_id
    bundle = base / "okf-bundle"
    bundle.mkdir(parents=True, exist_ok=True)
    nodes, notes = [], []
    for i, (title, body) in enumerate(subject["concepts"], 1):
        nid = f"concept-{i}"
        (bundle / f"{nid}.md").write_text(
            f"---\ntype: concept\ntitle: {title}\ndescription: {body[:120]}\ntags: [{subject['key']}]\n"
            f"importance: high\n---\n\n# {title}\n\n{body}\n")
        nodes.append({"id": nid, "title": title, "description": body[:160], "tags": [subject["key"]],
                      "file_path": f"okf-bundle/{nid}.md", "importance": "high"})
        notes.append(f"## {title}\n\n{body}")
    edges = [{"source": nodes[i]["id"], "target": nodes[i + 1]["id"], "relationship": "leads_to"}
             for i in range(len(nodes) - 1)]
    graph = {"student_id": "demo", "upload_id": upload_id, "filename": filename, "created_at": _ts(when),
             "total_nodes": len(nodes), "total_edges": len(edges), "entry_node": nodes[0]["id"],
             "nodes": nodes, "edges": edges}
    (base / "knowledge-graph.json").write_text(json.dumps(graph, indent=2))
    (base / "knowledge-graph-summary.md").write_text(
        f"# {subject['title']}\n\n" + "\n".join(f"- {n['title']}" for n in nodes))
    text = f"# {subject['title']}\n\n" + "\n\n".join(notes)
    up_dir = UPLOADS_ROOT / upload_id
    up_dir.mkdir(parents=True, exist_ok=True)
    (up_dir / _slug(subject["title"])).with_suffix(".md").write_text(text)

    conn.execute(
        """INSERT INTO uploads (id, student_id, professor_id, filename, upload_path, okf_bundle_path, graph_path,
                                okf_ready, viva_completed, uploaded_at, display_name, is_library, school_id)
           VALUES (?,NULL,?,?,?,?,?,TRUE,FALSE,?,?,TRUE,?)""",
        (upload_id, admin_id, filename, str((up_dir / _slug(subject["title"])).with_suffix(".md")), str(bundle),
         str(base / "knowledge-graph.json"), _ts(when), subject["title"], school_id))
    # flashcards for guided tests
    conn.execute("INSERT INTO prep_sets (upload_id, status, done_chunks, total_chunks, error, updated_at) "
                 "VALUES (?,'ready',1,1,NULL,?)", (upload_id, _ts(when)))
    for pos, (topic, q, a) in enumerate(subject["flashcards"]):
        conn.execute("INSERT INTO prep_items (id, upload_id, kind, position, topic, question, answer, explanation, "
                     "options, correct_index, difficulty, created_at) VALUES (?,?,?,?,?,?,?,?,NULL,NULL,?,?)",
                     (f"demo_card_{uuid.uuid4().hex[:12]}", upload_id, "flashcard", pos, topic, q, a, "", "medium", _ts(when)))
    return upload_id


# ── simulated answers, marked by the app's own marking code ───────────────

def _letters():
    from ..routes.viva import _LETTERS, _parse_selection
    return _LETTERS, _parse_selection


def _answer(q: dict, skill: float, rng: random.Random) -> dict:
    """What a student with this skill (0..1) would submit for one question."""
    t = question_gen.qtype(q)
    if t == "mcq":
        if rng.random() < skill:
            pick = q["correct_index"]
        else:
            pick = rng.choice([i for i in range(len(q["options"])) if i != q["correct_index"]])
        return {"text": "ABCDEF"[pick], "match": None, "order": None}
    if t == "fill_blank":
        r = rng.random()
        if r < skill * 0.92:
            given = rng.choice([q["answer"], q["answer"], q["answer"].lower(), *q.get("alternatives", [])])
        elif r < skill * 0.92 + 0.08:
            given = ""                                            # left blank
        else:
            given = rng.choice(WRONG_FILL.get(q["answer"], ["I don't know"]))
        return {"text": given, "match": None, "order": None}
    n = len(q["right"])
    order = list(range(n))
    while order == sorted(order):
        rng.shuffle(order)
    pos = {orig: shown for shown, orig in enumerate(order)}       # where each right item appears
    chosen = []
    for i in range(n):
        chosen.append(pos[i] if rng.random() < skill + 0.05 else None)
    wrong = [i for i in range(n) if chosen[i] is None]
    free = [pos[i] for i in wrong]
    rng.shuffle(free)
    for i, f in zip(wrong, free):
        chosen[i] = f
    return {"text": None, "match": chosen, "order": order}


def _grade(pct: float) -> str:
    from ..routes.viva import _grade_pct
    return _grade_pct(pct)


def _attempt(conn, event: dict, paper: list, roll: str, name: str, skill: float, start: datetime, rng: random.Random):
    letters, parse = _letters()
    log, correct = [], 0
    for n, q in enumerate(paper, 1):
        a = _answer(q, skill, rng)
        entry = question_gen.mark(q, text=a["text"], match=a["match"], right_order=a["order"],
                                  mpq=1, letters=letters, parse_selection=parse)
        correct += bool(entry["is_correct"])
        m = entry["marks_awarded"]
        log.append({"question_number": n, "node": f"Question {n}", "level": "medium", "is_followup": False,
                    **entry, "knowledge": m, "understanding": m, "application": m})
    obtained = round(sum(e["marks_awarded"] for e in log), 2)
    max_marks = event["total_marks"]
    pct = obtained / max_marks if max_marks else 0
    grade = _grade(pct)
    end = start + timedelta(minutes=rng.randint(6, 22), seconds=rng.randint(0, 59))
    sid = f"demo_sess_{uuid.uuid4().hex[:16]}"
    flagged_tabs = rng.random() < 0.06
    conn.execute(
        """INSERT INTO viva_sessions (id, student_id, upload_id, event_id, start_time, end_time, questions_asked,
                                      nodes_covered, question_log, tab_switch_count, warning_count, flagged, completed,
                                      session_status, completion_time)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,TRUE,'completed',?)""",
        (sid, roll, event["upload_id"], event["id"], _ts(start), _ts(end), len(paper), "[]", json.dumps(log),
         2 if flagged_tabs else 0, 1 if flagged_tabs else 0, False, _ts(end)))
    if flagged_tabs:
        for k in range(2):
            conn.execute("INSERT INTO integrity_log (id, session_id, event_type, timestamp) VALUES (?,?,?,?)",
                         (f"demo_int_{uuid.uuid4().hex[:12]}", sid, "tab_switch",
                          _ts(start + timedelta(minutes=2 + k * 3))))
    wrong = [e for e in log if not e["is_correct"]]
    if obtained == int(obtained):
        obtained = int(obtained)
    conn.execute(
        """INSERT INTO marks (id, student_id, upload_id, session_id, knowledge, understanding, confidence, application,
                              contribution, total, grade, strong_areas, areas_to_improve, overall_comment, created_at)
           VALUES (?,?,?,?,0,0,0,0,0,?,?,?,?,?,?)""",
        (f"demo_mark_{uuid.uuid4().hex[:12]}", roll, event["upload_id"], sid, obtained, grade,
         json.dumps([] if wrong else ["Consistent accuracy across all questions"]),
         json.dumps([e["question"][:80] for e in wrong[:3]]),
         f"Scored {obtained}/{max_marks} marks — {correct} of {len(paper)} fully correct ({round(pct * 100)}%).", _ts(end)))
    return sid


def _seed_school(conn, school: dict, rng: random.Random, subjects: dict, now: datetime, created: dict,
                 session_ids: list):
    sid = f"demo_school_{school['key']}"
    opened = now - timedelta(days=rng.randint(70, 90))
    group_id = f"demo_group_{school['group']}" if school.get("group") else None
    conn.execute("INSERT INTO schools (id, name, code, city, created_at, group_id) VALUES (?,?,?,?,?,?)",
                 (sid, school["name"], school["code"], school["city"], _ts(opened), group_id))
    admin_id = f"demo_admin_{school['key']}"
    conn.execute("INSERT INTO admins (id, username, password_hash, display_name, role, school_id, created_at) "
                 "VALUES (?,?,?,?,'school',?,?)",
                 (admin_id, school["admin"][0], _hash(PASSWORD), school["admin"][1], sid, _ts(opened)))
    created["schools"] += 1
    created["admins"] += 1

    teacher_ids = []
    for i, (user, name) in enumerate(school["teachers"]):
        tid = f"demo_prof_{school['key']}_{i + 1}"
        conn.execute("INSERT INTO professors (id, username, password_hash, display_name, school_id, created_at) "
                     "VALUES (?,?,?,?,?,?)", (tid, user, _hash(PASSWORD), name, sid, _ts(opened + timedelta(days=1 + i))))
        teacher_ids.append(tid)
        created["teachers"] += 1

    # students: a stable "skill" each, so a student does similarly well across tests
    students = []
    used = set()
    for n in range(1, rng.randint(42, 48) + 1):
        while True:
            full = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
            if full not in used:
                used.add(full)
                break
        roll = f"{school['roll']}{n:03d}"
        skill = min(0.97, max(0.25, rng.gauss(0.68, 0.16)))
        students.append((roll, full, skill))
        conn.execute("INSERT INTO students (id, roll_number, name, master_folder, total_uploads, created_at, "
                     "roster_uploaded, school_id) VALUES (?,?,?,'',0,?,TRUE,?)",
                     (roll, roll, full, _ts(opened + timedelta(days=3)), sid))
        created["students"] += 1

    content = {}
    for k, key in enumerate(school["subjects"]):
        content[key] = _write_content(conn, school, subjects[key], sid, admin_id, opened + timedelta(days=2 + k))
        created["content"] += 1

    # tests: each subject gets 1–2 tests by different teachers, spread over the last six weeks
    plan = []
    for k, key in enumerate(school["subjects"]):
        for j in range(rng.choice([1, 2])):
            plan.append((key, teacher_ids[(k + j) % len(teacher_ids)], TITLES[key][j]))
    plan.sort(key=lambda _: rng.random())
    for t, (key, tid, title) in enumerate(plan):
        days_ago = 42 - t * (40 // max(1, len(plan))) - rng.randint(0, 3)
        when = now - timedelta(days=max(1, days_ago), hours=rng.randint(1, 6))
        mode = "guided" if "Practice" in title else "unguided"
        paper = [dict(q, marks=TYPE_MARKS[q["type"]]) for q in subjects[key]["paper"]]
        # questions keep the hand-written order, but MCQ options are shuffled per test
        for q in paper:
            if q["type"] == "mcq":
                right = q["options"][q["correct_index"]]
                opts = q["options"][:]
                rng.shuffle(opts)
                q["options"], q["correct_index"] = opts, opts.index(right)
        counts = {ty: sum(1 for q in paper if q["type"] == ty) for ty in question_gen.TYPES}
        total = question_gen.paper_total(paper)
        eid = f"demo_ev_{school['key']}_{t + 1}"
        conn.execute(
            """INSERT INTO viva_events (id, professor_id, upload_id, upload_ids, title, event_date, start_time, end_time,
                                        status, max_students, num_questions, marks_per_question, question_types,
                                        type_marks, total_marks, questions_json, created_at, mode)
               VALUES (?,?,?,?,?,?,'','','scheduled',60,?,1,?,?,?,?,?,?)""",
            (eid, tid, content[key], json.dumps([content[key]]), title, when.date().isoformat(), len(paper),
             json.dumps(counts), json.dumps(TYPE_MARKS), total, json.dumps(paper), _ts(when), mode))
        created["tests"] += 1
        event = {"id": eid, "upload_id": content[key], "total_marks": total}

        roster = rng.sample(students, k=min(len(students), rng.randint(30, 40)))
        recent = days_ago <= 4
        finished_share = rng.uniform(0.35, 0.6) if recent else rng.uniform(0.8, 0.97)
        for roll, name, skill in roster:
            conn.execute("INSERT INTO event_students (id, event_id, roll_number, name, email, added_at) "
                         "VALUES (?,?,?,?,'',?)", (f"demo_es_{uuid.uuid4().hex[:12]}", eid, roll, name, _ts(when)))
            if rng.random() < finished_share:
                start = when + timedelta(hours=rng.uniform(0.5, 30 if recent else 72))
                session_ids.append(_attempt(conn, event, paper, roll, name,
                                            min(0.98, max(0.1, skill + rng.gauss(0, 0.08))), start, rng))
                created["attempts"] += 1
    conn.commit()


def _seed_groups(conn, now: datetime, created: dict):
    for g in GROUPS:
        gid = f"demo_group_{g['key']}"
        if conn.execute("SELECT 1 FROM school_groups WHERE id=?", (gid,)).fetchone():
            continue
        when = _ts(now - timedelta(days=95))
        conn.execute("INSERT INTO school_groups (id, name, code, created_at) VALUES (?,?,?,?)", (gid, g["name"], g["code"], when))
        conn.execute("INSERT INTO admins (id, username, password_hash, display_name, role, school_id, group_id, created_at) "
                     "VALUES (?,?,?,?,'group',NULL,?,?)",
                     (f"demo_gadmin_{g['key']}", g["admin"][0], _hash(PASSWORD), g["admin"][1], gid, when))
        created["groups"] = created.get("groups", 0) + 1
        created["admins"] += 1
    conn.commit()


# ── main ──────────────────────────────────────────────────────────────────

def _exists(conn) -> bool:
    return bool(conn.execute("SELECT 1 FROM schools WHERE id LIKE 'demo_%' LIMIT 1").fetchone())


def remove():
    conn = get_conn()
    rolls = [r[0] for r in conn.execute("SELECT id FROM students WHERE school_id LIKE 'demo_%'").fetchall()]
    sess = "SELECT id FROM viva_sessions WHERE id LIKE 'demo_%'"
    conn.execute(f"DELETE FROM integrity_log WHERE session_id IN ({sess})")
    conn.execute("DELETE FROM marks WHERE id LIKE 'demo_%'")
    conn.execute("DELETE FROM viva_sessions WHERE id LIKE 'demo_%'")
    if IS_PG:
        conn.execute("DELETE FROM pariksha.test_results WHERE test_id LIKE 'demo_%'")
    conn.execute("DELETE FROM event_students WHERE event_id LIKE 'demo_%'")
    conn.execute("DELETE FROM viva_events WHERE id LIKE 'demo_%'")
    conn.execute("DELETE FROM prep_items WHERE upload_id LIKE 'demo_%'")
    conn.execute("DELETE FROM prep_sets WHERE upload_id LIKE 'demo_%'")
    conn.execute("DELETE FROM uploads WHERE id LIKE 'demo_%'")
    conn.execute("DELETE FROM students WHERE school_id LIKE 'demo_%'")
    conn.execute("DELETE FROM professors WHERE id LIKE 'demo_%'")
    conn.execute("DELETE FROM admins WHERE id LIKE 'demo_%'")
    conn.execute("DELETE FROM schools WHERE id LIKE 'demo_%'")
    conn.execute("DELETE FROM school_groups WHERE id LIKE 'demo_%'")
    conn.commit()
    conn.close()
    shutil.rmtree(SESSIONS_ROOT, ignore_errors=True)
    shutil.rmtree(UPLOADS_ROOT, ignore_errors=True)
    print(f"Removed the demo schools ({len(rolls)} demo students).")


def seed():
    init_db()                                        # makes sure the schools columns exist
    conn = get_conn()
    if _exists(conn):
        conn.close()
        sys.exit("Demo data is already there. Run with --remove first to recreate it.")
    rng = random.Random(2026)
    subjects = {s["key"]: s for s in SUBJECTS}
    now = datetime.now(IST)
    created = {"schools": 0, "admins": 0, "teachers": 0, "students": 0, "content": 0, "tests": 0, "attempts": 0}
    session_ids = []

    _seed_groups(conn, now, created)
    for school in SCHOOLS:
        _seed_school(conn, school, rng, subjects, now, created, session_ids)
    conn.close()

    _report(session_ids, created)


def add_groups():
    """For a portal seeded before school groups existed: add the demo groups, put the existing
    demo schools in them and add the demo branches that are missing. Leaves everything else alone."""
    init_db()
    conn = get_conn()
    if not _exists(conn):
        conn.close()
        sys.exit("No demo data yet. Run without flags to add all of it.")
    rng = random.Random(2027)
    subjects = {s["key"]: s for s in SUBJECTS}
    now = datetime.now(IST)
    created = {"schools": 0, "admins": 0, "teachers": 0, "students": 0, "content": 0, "tests": 0, "attempts": 0}
    session_ids = []
    _seed_groups(conn, now, created)
    for school in SCHOOLS:
        sid = f"demo_school_{school['key']}"
        if conn.execute("SELECT 1 FROM schools WHERE id=?", (sid,)).fetchone():
            if school.get("group"):
                conn.execute("UPDATE schools SET group_id=? WHERE id=?", (f"demo_group_{school['group']}", sid))
                conn.commit()
            continue
        _seed_school(conn, school, rng, subjects, now, created, session_ids)
    conn.close()
    _report(session_ids, created)


def _report(session_ids: list, created: dict):
    from ..services import results_sync
    synced = sum(1 for s in session_ids if results_sync.sync_attempt(s))
    print("Demo data added:", ", ".join(f"{v} {k}" for k, v in created.items()), f"({synced} synced to reports)")
    print(f"Logins (password for all: {PASSWORD}):")
    for g in GROUPS:
        print(f"  {g['name']}: group admin {g['admin'][0]}")
    for s in SCHOOLS:
        print(f"  {s['name']}: school admin {s['admin'][0]}; teachers {', '.join(u for u, _ in s['teachers'])}; "
              f"students {s['roll']}001 … (any name)")


if __name__ == "__main__":
    if "--remove" in sys.argv:
        remove()
    elif "--groups" in sys.argv:
        add_groups()
    else:
        seed()
