import os, re, json, csv, io, uuid, hashlib, hmac, smtplib, logging
from datetime import datetime, timedelta
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from typing import Optional

log = logging.getLogger(__name__)

from fastapi import APIRouter, HTTPException, UploadFile, File, Form
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from ..database.db import get_conn
from ..services.hermes_client import hermes_client
from ..services import question_gen, content_library, lms_login, modules, question_bank

router = APIRouter(prefix="/professor", tags=["professor"])


PROFESSOR_PIN = os.getenv("PROFESSOR_PIN", "prof1234")   # kept for backward-compat

# ═══════════════════════════════════════════════════════════
#  AUTH  (username + password, stateless token)
# ═══════════════════════════════════════════════════════════

def _hash(pw: str) -> str:
    return hashlib.sha256(pw.encode()).hexdigest()

def _make_token(professor_id: str, pw_hash: str) -> str:
    secret = os.getenv("TOKEN_SECRET", "viva-secret-2026")
    return hashlib.sha256(f"{professor_id}:{pw_hash}:{secret}".encode()).hexdigest()

def _professor_by_token(token: str) -> Optional[dict]:
    conn = get_conn()
    rows = conn.execute("SELECT * FROM professors").fetchall()
    conn.close()
    for p in rows:
        if hmac.compare_digest(token, _make_token(p["id"], p["password_hash"])):
            return dict(p)
    return None

def _auth(token: str) -> dict:
    prof = _professor_by_token(token)
    if not prof:
        raise HTTPException(401, "Invalid or expired token. Please log in again.")
    return prof


class LoginRequest(BaseModel):
    username: str
    password: str

@router.post("/login")
async def professor_login(req: LoginRequest):
    conn = get_conn()
    prof = conn.execute(
        "SELECT * FROM professors WHERE username=?", (req.username.strip(),)
    ).fetchone()
    conn.close()
    if not prof or not hmac.compare_digest(prof["password_hash"], _hash(req.password)):
        raise HTTPException(401, "Invalid username or password")
    return login_result(prof)


def login_result(prof) -> dict:
    token = _make_token(prof["id"], prof["password_hash"])
    return {"token": token, "professor_id": prof["id"], "display_name": prof["display_name"],
            "school_id": prof["school_id"], "school_name": _school_name(prof["school_id"]),
            "certificates": _certificate_settings(prof["school_id"])}


def _school_name(school_id) -> str:
    return _school(school_id).get("name", "")


def _school(school_id) -> dict:
    if not school_id:
        return {}
    conn = get_conn()
    r = conn.execute("SELECT * FROM schools WHERE id=?", (school_id,)).fetchone()
    conn.close()
    return dict(r) if r else {}


def _certificate_settings(school_id) -> dict:
    s = _school(school_id)
    return {"enabled": bool(s.get("certificates_enabled")), "min_pct": float(s.get("certificate_min_pct") or 0)}


@router.get("/me")
async def professor_me(token: str):
    prof = _auth(token)
    return {"professor_id": prof["id"], "username": prof["username"], "display_name": prof["display_name"],
            "school_id": prof["school_id"], "school_name": _school_name(prof["school_id"]),
            "certificates": _certificate_settings(prof["school_id"])}


# ═══════════════════════════════════════════════════════════
#  CONTENT  (the admin's library; read-only for teachers)
# ═══════════════════════════════════════════════════════════

CONTENT_MANAGED = "Content is managed by your admin. Choose from the content library when you create a test."


@router.post("/content/upload")
async def upload_content(token: str = Form(...), file: UploadFile = File(None)):
    _auth(token)
    raise HTTPException(403, CONTENT_MANAGED)


@router.get("/content")
async def list_content(token: str):
    """The content library the school's admin has uploaded (read-only for teachers)."""
    prof = _auth(token)
    return content_library.list_library(prof["school_id"])


def _own_content(prof: dict, upload_id: str):
    if content_library.upload_school(upload_id) != prof["school_id"]:
        raise HTTPException(404, "Content not found")


class ModulesAvailable(BaseModel):
    available: dict[str, bool]


@router.put("/content/{upload_id}/modules")
async def set_modules_available(upload_id: str, token: str, req: ModulesAvailable):
    """Choose which modules this school's students can prepare from."""
    prof = _auth(token)
    _own_content(prof, upload_id)
    return content_library.set_available(upload_id, req.available)


@router.get("/modules/{module_id}/bank")
async def module_bank(module_id: str, token: str, retry: bool = False):
    """One module's flashcards, questions and answers. retry: make them again after a failure."""
    prof = _auth(token)
    conn = get_conn()
    m = conn.execute("SELECT * FROM content_modules WHERE id=?", (module_id,)).fetchone()
    conn.close()
    if not m:
        raise HTTPException(404, "Module not found")
    _own_content(prof, m["upload_id"])
    question_bank.ensure([m["bank_key"]], retry=retry)
    b = question_bank.load([m["bank_key"]])[m["bank_key"]]
    return {"id": m["id"], "name": modules.name(m), "status": b["status"], **b["items"]}


# ═══════════════════════════════════════════════════════════
#  EVENTS + SLOTS
# ═══════════════════════════════════════════════════════════

# Live progress of question generation, keyed by a client-chosen progress_id.
# In-memory is enough: it only lives for the duration of one create request.
_event_progress: dict = {}

def _set_event_progress(pid, stage, attempt=0, **extra):
    if not pid:
        return
    _event_progress[pid] = {"stage": stage, "attempt": attempt,
                            "updated": datetime.utcnow().timestamp(), **extra}
    # drop entries older than 10 minutes
    cutoff = datetime.utcnow().timestamp() - 600
    for k in [k for k, v in _event_progress.items() if v["updated"] < cutoff]:
        _event_progress.pop(k, None)


VOICE_MAX_MARKS = 100   # the music platform's voice-match score is out of 100

# Swarasthana Exercise options on the Gurusish Music Platform (src/features/voice/engine/theory.ts)
VOICE_RAGAS = {
    "mmg": ("Mayamalavagowla", ["Sa", "Ri1", "Ga3", "Ma1", "Pa", "Dha1", "Ni3"]),
    "shankarabharanam": ("Shankarabharanam", ["Sa", "Ri2", "Ga3", "Ma1", "Pa", "Dha2", "Ni3"]),
    "mohanam": ("Mohanam", ["Sa", "Ri2", "Ga3", "Pa", "Dha2"]),
    "hamsadhvani": ("Hamsadhvani", ["Sa", "Ri2", "Ga3", "Pa", "Ni3"]),
    "hindolam": ("Hindolam", ["Sa", "Ga2", "Ma1", "Dha1", "Ni2"]),
}
VOICE_APPS = {"swarasthana": "Swarasthana Exercise", "varisai": "Varisai Studio"}   # voice assessments made before the choice: swarasthana
VOICE_PITCHES = {"C": 130.81, "C#": 138.59, "D": 146.83, "D#": 155.56, "E": 164.81, "F": 174.61,
                 "F#": 185.0, "G": 196.0, "G#": 207.65, "A": 220.0, "A#": 233.08, "B": 246.94}
VOICE_PROGRAMS = {"none": "Off", "warmup": "Warm-up Routine",
                  "speed": "Speed Builder", "endurance": "Endurance Challenge"}
VOICE_PROGRAM_SECONDS = {"warmup": 62, "speed": 68, "endurance": 83}   # a routine's own length (beats / BPM per stage)
VOICE_SECONDS = (15, 300)                                              # how long a teacher can make the recording
SONG_SECONDS = (30, 600)
VOICE_STRICTNESS = {"gentle": "Gentle (±35 cents)", "standard": "Standard (±25 cents)", "strict": "Strict (±15 cents)"}


# Settings a teacher can leave to the student (the rest are locked to the teacher's choice)
VOICE_CHANGEABLE = ("raga", "principal_index", "key", "bpm", "program", "strictness", "drone")
VOICE_LABELS = {"raga": "raga", "principal_index": "middle note", "key": "key", "bpm": "tempo",
                "program": "challenge routine", "strictness": "scoring strictness", "drone": "tanpura"}


def voice_middle_notes(raga: str) -> list:
    """Middle-note choices for a raga, as the Swarasthana Exercise offers them: (scale index, label),
    from upper Ma down to lower Dha."""
    swaras = VOICE_RAGAS[raga][1]
    n = len(swaras)
    lo = next((i for i, s in enumerate(swaras) if s.startswith("D")), 5)
    hi = 2 * n + next((i for i, s in enumerate(swaras) if s.startswith("M")), -1)   # no Ma: up to upper Ni
    out = []
    for octave in (-1, 0, 1):
        for i, s in enumerate(swaras):
            idx = (octave + 1) * n + i
            if lo <= idx <= hi:
                out.append((idx, s + (" (upper)" if octave > 0 else " (lower)" if octave < 0 else "")))
    return list(reversed(out))


def clean_seconds(value, limits: tuple, default: int) -> int:
    """The recording length a teacher set, in seconds."""
    try:
        s = int(default if value is None else value)
    except (TypeError, ValueError):
        raise HTTPException(400, "The recording length must be a number of seconds.")
    if not limits[0] <= s <= limits[1]:
        raise HTTPException(400, f"The recording length must be from {limits[0]} seconds to {limits[1] // 60} minutes.")
    return s


def voice_sung_seconds(duration_s: int, bpm: int) -> float:
    """How long the exercise really runs: a 4-beat count-in, then whole notes of 4 beats that best fit
    the teacher's length. Same rule as assessmentStages() on the music platform."""
    notes = max(1, int(duration_s * bpm / 240 + 0.5))
    return (4 + 4 * notes) * 60 / bpm


def clean_voice_config(v: Optional[dict]) -> dict:
    """The teacher's settings for a voice assessment, checked against what the music platform offers.
    "app" is the part of the platform it is sung in: the Swarasthana Exercise or Varisai Studio."""
    v = v or {}
    app = v.get("app") or "swarasthana"
    if app not in VOICE_APPS:
        raise HTTPException(400, "Choose the Swarasthana Exercise or Varisai Studio.")
    if app == "varisai":
        return clean_varisai_config(v)
    raga = v.get("raga") or "mmg"
    if raga not in VOICE_RAGAS:
        raise HTTPException(400, "Choose one of the ragas the Swarasthana Exercise offers.")
    middle = {i for i, _ in voice_middle_notes(raga)}
    n = len(VOICE_RAGAS[raga][1])
    principal = int(v.get("principal_index", n))             # default: middle-octave Sa
    if principal not in middle:
        raise HTTPException(400, "Choose a middle note that belongs to the raga.")
    key = v.get("key") or "C"
    if key not in VOICE_PITCHES:
        raise HTTPException(400, "Choose a key (pitch of Sa) from C to B.")
    program = v.get("program") or "none"
    if program not in VOICE_PROGRAMS:
        raise HTTPException(400, "Choose a challenge routine, or Off.")
    try:
        bpm = int(v.get("bpm") or 60)
    except (TypeError, ValueError):
        raise HTTPException(400, "Tempo must be a number.")
    if not 30 <= bpm <= 240:
        raise HTTPException(400, "Tempo must be between 30 and 240 BPM.")
    strictness = v.get("strictness") or "standard"
    if strictness not in VOICE_STRICTNESS:
        raise HTTPException(400, "Choose a scoring strictness.")
    label = dict(voice_middle_notes(raga))[principal]
    allowed = v.get("student_can_change") or []
    if not isinstance(allowed, list) or any(k not in VOICE_CHANGEABLE for k in allowed):
        raise HTTPException(400, "Unknown setting in the list students can change.")
    if program != "none" and "program" not in allowed:
        allowed = [k for k in allowed if k != "bpm"]         # a fixed routine sets its own tempo
    return {"app": app, "raga": raga, "raga_name": VOICE_RAGAS[raga][0], "principal_index": principal, "middle_note": label,
            "key": key, "pitch": VOICE_PITCHES[key], "bpm": bpm, "program": program,
            "program_name": VOICE_PROGRAMS[program], "strictness": strictness,
            "strictness_name": VOICE_STRICTNESS[strictness], "drone": bool(v.get("drone", True)),
            "duration_s": (seconds := clean_seconds(v.get("duration_s"), VOICE_SECONDS, 60)),
            "length_s": VOICE_PROGRAM_SECONDS.get(program, seconds),   # a routine has its own length
            "video": bool(v.get("video", False)),                      # camera required, or not used at all
            "student_can_change": [k for k in VOICE_CHANGEABLE if k in allowed],
            "feedback": True}   # the microphone only scores with live voice feedback on


def voice_same_middle(raga: str, idx: int, new_raga: str) -> int:
    """A locked middle note when the student picks another raga: the same swara (Ri1 -> Ri2) where
    the raga has it, else middle Sa. Same rule as sameMiddleNote() on the music platform."""
    old, new = VOICE_RAGAS[raga][1], VOICE_RAGAS[new_raga][1]
    if raga == new_raga:
        return idx
    name = old[idx % len(old)].rstrip("0123456789")
    i = next((i for i, s in enumerate(new) if s.rstrip("0123456789") == name), None)
    if i is not None:
        j = (idx // len(old)) * len(new) + i
        if j in {k for k, _ in voice_middle_notes(new_raga)}:
            return j
    return len(new)


def voice_sung_config(cfg: dict, sung: dict) -> dict:
    """The settings a student sang with. Locked ones must be the teacher's (400 if not); values the
    music platform didn't send count as unchanged. "student_changed" lists what the student chose."""
    if cfg.get("app") == "varisai":
        return varisai_sung_config(cfg, sung)
    allowed = set(cfg.get("student_can_change") or [])
    got = {k: (cfg[k] if sung.get(k) is None else sung[k]) for k in VOICE_CHANGEABLE}
    if got["raga"] not in VOICE_RAGAS:
        raise HTTPException(400, "That raga isn't one the Swarasthana Exercise offers.")
    want = dict(cfg)
    if "raga" in allowed:
        want["principal_index"] = voice_same_middle(cfg["raga"], cfg["principal_index"], got["raga"])
        if sung.get("principal_index") is None:
            got["principal_index"] = want["principal_index"]
    if got["program"] != "none":
        got["bpm"] = cfg["bpm"]                              # a routine sets its own tempo per stage
    wrong = [VOICE_LABELS[k] for k in VOICE_CHANGEABLE if k not in allowed and got[k] != want[k]]
    if wrong:
        raise HTTPException(400, f"That session wasn't sung with your teacher's settings ({', '.join(wrong)}). Sing again "
                                 "on the page opened from Pariksha, then send the new score.")
    out = clean_voice_config({**got, "student_can_change": list(allowed),
                              "duration_s": cfg.get("duration_s"), "video": cfg.get("video", False)})
    if "duration_s" not in cfg:                              # made before teachers set these
        for k in ("duration_s", "length_s", "video"):
            out.pop(k)
    out["student_can_change"] = list(cfg.get("student_can_change") or [])
    out["student_changed"] = [k for k in VOICE_CHANGEABLE if k in allowed and got[k] != cfg[k]]
    return out


# Varisai Studio's lessons and ragas, written by the music platform's scripts/export-lessons.ts
_VARISAI = json.loads((Path(__file__).resolve().parent.parent / "services" / "varisai_lessons.json").read_text(encoding="utf-8"))
VARISAI_LESSONS = {l["value"]: l for c in _VARISAI["categories"] for l in c["lessons"]}
VARISAI_RAGAS = {r["value"]: r["label"] for r in _VARISAI["ragas"]}
VARISAI_SPEEDS = {"1": "1st speed", "2": "2nd speed", "4": "3rd speed"}
VARISAI_MODES = {"solo": "Sing along", "guru_shishya": "Guru-Shishya"}
VARISAI_UNITS = {"line": "Every line", "2lines": "Every 2 lines", "4beats": "Every 4 beats", "8beats": "Every 8 beats"}
VARISAI_TIMES = (1, 5)
VARISAI_MAX_SECONDS = 600
VARISAI_MAX_RATE = 240               # swaras a minute; faster ones are too short to score
# The lesson, tempo, speed and repeats decide the length, so they are always the teacher's
VARISAI_CHANGEABLE = ("raga", "key", "strictness", "drone")
VARISAI_FIXED = {"lesson": "lesson", "bpm": "tempo", "speed": "speed", "guru_mode": "lesson style",
                 "rep_unit": "repetition", "times": "times through"}


def varisai_seconds(beats: int, bpm: int, speed: str, guru_mode: str, times: int) -> float:
    """How long a lesson plays: 4 beats in and 4 out, and every swara once (twice in Guru-Shishya,
    where the guru leads each phrase). Same as PlaybackController on the music platform."""
    return 60 / bpm * (8 + beats * times * (2 if guru_mode == "guru_shishya" else 1) / int(speed))


def clean_varisai_config(v: dict) -> dict:
    lesson = VARISAI_LESSONS.get(v.get("lesson") or "sarali_1")
    if not lesson:
        raise HTTPException(400, "Choose one of Varisai Studio's lessons.")

    def pick(name, options, default, message):
        value = str(v.get(name) or default)
        if value not in options:
            raise HTTPException(400, message)
        return value
    raga = pick("raga", VARISAI_RAGAS, lesson["raga"] or "mayamalavagowla", "Choose one of the ragas Varisai Studio offers.")
    key = pick("key", VOICE_PITCHES, "C", "Choose a key (pitch of Sa) from C to B.")
    speed = pick("speed", VARISAI_SPEEDS, "1", "Choose 1st, 2nd or 3rd speed.")
    mode = pick("guru_mode", VARISAI_MODES, "solo", "Choose Sing along or Guru-Shishya.")
    unit = pick("rep_unit", VARISAI_UNITS, "line", "Choose how much the guru sings at a time.")
    strictness = pick("strictness", VOICE_STRICTNESS, "standard", "Choose a scoring strictness.")
    try:
        bpm, times = int(v.get("bpm") or 60), int(v.get("times") or 1)
    except (TypeError, ValueError):
        raise HTTPException(400, "Tempo and times through must be numbers.")
    if not 30 <= bpm <= 240:
        raise HTTPException(400, "Tempo must be between 30 and 240 BPM.")
    if bpm * int(speed) > VARISAI_MAX_RATE:
        raise HTTPException(400, f"That is too fast to score. At {VARISAI_SPEEDS[speed]}, use {VARISAI_MAX_RATE // int(speed)} BPM or less.")
    if not VARISAI_TIMES[0] <= times <= VARISAI_TIMES[1]:
        raise HTTPException(400, f"Students can sing the lesson {VARISAI_TIMES[0]} to {VARISAI_TIMES[1]} times.")
    seconds = round(varisai_seconds(lesson["beats"], bpm, speed, mode, times))
    if seconds > VARISAI_MAX_SECONDS:
        raise HTTPException(400, f"That recording would last over {VARISAI_MAX_SECONDS // 60} minutes. Choose a faster tempo or fewer times through.")
    allowed = v.get("student_can_change") or []
    if not isinstance(allowed, list) or any(k not in VARISAI_CHANGEABLE for k in allowed):
        raise HTTPException(400, "Unknown setting in the list students can change.")
    return {"app": "varisai", "lesson": lesson["value"], "lesson_name": lesson["label"],
            "raga": raga, "raga_name": VARISAI_RAGAS[raga], "key": key, "pitch": VOICE_PITCHES[key], "bpm": bpm,
            "speed": speed, "speed_name": VARISAI_SPEEDS[speed], "guru_mode": mode, "guru_mode_name": VARISAI_MODES[mode],
            "rep_unit": unit, "times": times, "strictness": strictness, "strictness_name": VOICE_STRICTNESS[strictness],
            "drone": bool(v.get("drone", True)), "duration_s": seconds, "length_s": seconds, "video": bool(v.get("video", False)),
            "student_can_change": [k for k in VARISAI_CHANGEABLE if k in allowed], "feedback": True}


def varisai_sung_config(cfg: dict, sung: dict) -> dict:
    """voice_sung_config() for Varisai Studio."""
    allowed = cfg.get("student_can_change") or []
    names = {**VARISAI_FIXED, **{k: VOICE_LABELS[k] for k in VARISAI_CHANGEABLE}}
    got = {k: (cfg[k] if sung.get(k) in (None, "") else sung[k]) for k in names}
    wrong = [label for k, label in names.items() if k not in allowed and got[k] != cfg[k]]
    if wrong:
        raise HTTPException(400, f"That lesson wasn't sung with your teacher's settings ({', '.join(wrong)}). Sing again "
                                 "on the page opened from Pariksha, then submit.")
    out = clean_varisai_config({**cfg, **got})
    out["student_changed"] = [k for k in VARISAI_CHANGEABLE if k in allowed and got[k] != cfg[k]]
    return out


def voice_config_of(e) -> Optional[dict]:
    """A voice assessment's settings; ones made before teachers chose settings use the defaults."""
    if "mode" not in e.keys() or e["mode"] != "voice":
        return None
    try:
        if "voice_config" in e.keys() and e["voice_config"]:
            c = e["voice_config"]
            return json.loads(c) if isinstance(c, str) else c
    except Exception:
        pass
    return clean_voice_config({})


def test_type_name(e) -> str:
    """What kind of test it is, in the words the pages use (testTypeName in LMS-FE)."""
    mode = mode_of(e)
    if mode == "song":
        return "Song recording"
    if mode != "voice":
        return "Theory"
    v = voice_config_of(e)
    return "Voice assessment · " + ((v.get("lesson_name") or "Varisai Studio").replace(" - ", " ").title()
                                    if v.get("app") == "varisai" else VOICE_APPS["swarasthana"])


@router.get("/voice-options")
async def voice_options(token: str):
    """What a teacher can choose for a voice assessment."""
    _auth(token)
    return {
        "ragas": [{"value": k, "label": name, "middle_notes": [{"value": i, "label": l} for i, l in voice_middle_notes(k)],
                   "default_middle": len(sw)} for k, (name, sw) in VOICE_RAGAS.items()],
        "keys": [{"value": k, "label": k} for k in VOICE_PITCHES],
        "programs": [{"value": k, "label": l, "seconds": VOICE_PROGRAM_SECONDS.get(k)} for k, l in VOICE_PROGRAMS.items()],
        "strictness": [{"value": k, "label": l} for k, l in VOICE_STRICTNESS.items()],
        "varisai": {"categories": _VARISAI["categories"], "ragas": _VARISAI["ragas"],
                    "speeds": [{"value": k, "label": l} for k, l in VARISAI_SPEEDS.items()],
                    "modes": [{"value": k, "label": l} for k, l in VARISAI_MODES.items()],
                    "units": [{"value": k, "label": l} for k, l in VARISAI_UNITS.items()],
                    "max_seconds": VARISAI_MAX_SECONDS, "max_rate": VARISAI_MAX_RATE, "max_times": VARISAI_TIMES[1]},
    }


def _create_voice_event(prof: dict, req) -> dict:
    """A voice assessment: no question paper and no content — students sing on the Gurusish
    Music Platform, which reports the voice-match score (0–100) back to Pariksha."""
    title = (req.title or "").strip()
    if len(title) < 2:
        raise HTTPException(400, "Give the voice assessment a title.")
    config = clean_voice_config(req.voice)
    event_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    conn = get_conn()
    conn.execute(
        """INSERT INTO viva_events
           (id,professor_id,upload_id,title,event_date,start_time,end_time,status,max_students,
            num_questions,marks_per_question,questions_json,question_types,type_marks,total_marks,upload_ids,mode,created_at,voice_config)
           VALUES (?,?,?,?,?,?,?,'scheduled',?,?,?,?,?,?,?,?,?,?,?)""",
        (event_id, prof["id"], "", title, req.event_date or now[:10], "", "", max(1, min(200, req.max_students)),
         1, VOICE_MAX_MARKS, None, json.dumps({"voice": 1}), json.dumps({"voice": VOICE_MAX_MARKS}),
         VOICE_MAX_MARKS, json.dumps([]), "voice", now, json.dumps(config)),
    )
    conn.commit()
    conn.close()
    return {"event_id": event_id, "num_questions": 1, "question_types": {"voice": 1}, "requested": {"voice": 1},
            "marks_per_question": VOICE_MAX_MARKS, "type_marks": {"voice": VOICE_MAX_MARKS},
            "total_marks": VOICE_MAX_MARKS, "mode": "voice", "voice": config, "reused_from_earlier": 0}


def song_config_of(e) -> Optional[dict]:
    """A song recording test's settings: the song to sing, the teacher's instructions, how long the
    recording is and whether it's on camera. The last two are None on tests made before teachers set
    them: the student stops the recording, and the camera only checks their face."""
    if "mode" not in e.keys() or e["mode"] != "song":
        return None
    try:
        c = e["voice_config"]
        c = json.loads(c) if isinstance(c, str) else c
        return {"song": c.get("song", ""), "instructions": c.get("instructions", ""),
                "duration_s": c.get("duration_s"), "video": c.get("video")}
    except Exception:
        return {"song": "", "instructions": "", "duration_s": None, "video": None}


def _create_song_event(prof: dict, req) -> dict:
    """A song recording: students sing on camera in Pariksha's music recorder and are scored out of 100."""
    title = (req.title or "").strip()
    if len(title) < 2:
        raise HTTPException(400, "Give the song recording test a title.")
    given = req.song or {}
    config = {"song": str(given.get("song") or "").strip()[:120],
              "instructions": str(given.get("instructions") or "").strip()[:500],
              "duration_s": clean_seconds(given.get("duration_s"), SONG_SECONDS, 120),
              "video": bool(given.get("video", True))}
    event_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    conn = get_conn()
    conn.execute(
        """INSERT INTO viva_events
           (id,professor_id,upload_id,title,event_date,start_time,end_time,status,max_students,
            num_questions,marks_per_question,questions_json,question_types,type_marks,total_marks,upload_ids,mode,created_at,voice_config)
           VALUES (?,?,?,?,?,?,?,'scheduled',?,?,?,?,?,?,?,?,?,?,?)""",
        (event_id, prof["id"], "", title, req.event_date or now[:10], "", "", max(1, min(200, req.max_students)),
         1, SONG_MAX_MARKS, None, json.dumps({"song": 1}), json.dumps({"song": SONG_MAX_MARKS}),
         SONG_MAX_MARKS, json.dumps([]), "song", now, json.dumps(config)),
    )
    conn.commit()
    conn.close()
    return {"event_id": event_id, "num_questions": 1, "question_types": {"song": 1}, "requested": {"song": 1},
            "marks_per_question": SONG_MAX_MARKS, "type_marks": {"song": SONG_MAX_MARKS},
            "total_marks": SONG_MAX_MARKS, "mode": "song", "song": config, "reused_from_earlier": 0}


SONG_MAX_MARKS = 100


@router.get("/events/progress/{progress_id}")
async def event_progress(progress_id: str, token: str):
    _auth(token)
    return _event_progress.get(progress_id) or {"stage": "pending", "attempt": 0}


class CreateEventRequest(BaseModel):
    progress_id:        Optional[str] = None   # lets the UI poll generation progress
    upload_ids:         Optional[list] = None  # library items to build the paper from
    upload_id:          Optional[str] = None   # legacy: a single item
    module_ids:         Optional[list[str]] = None  # chapters of those items to use; none of an item's: all of it
    title:              str
    num_questions:      int = 10   # legacy: MCQs only, used when question_types is absent
    # how many of each type, e.g. {"mcq": 5, "fill_blank": 3, "match": 2}
    question_types:     Optional[dict] = None
    marks_per_question: int = 1    # legacy: one value for every question
    # marks per question of each type, e.g. {"mcq": 1, "fill_blank": 2, "match": 4}
    # (a match question's marks are shared across its pairs)
    type_marks:         Optional[dict] = None
    event_date:         Optional[str] = None   # legacy (slots) — unused in the roster model
    start_time:         Optional[str] = None
    end_time:           Optional[str] = None
    max_students:       int = 50
    # "unguided" (shown as Exam): answers only at the end. "guided" (shown as Preparation): flashcards
    # to study first, and the right answer + explanation shown after every question.
    mode:               str = "unguided"
    # mode "voice": the settings the student must sing with (see clean_voice_config)
    voice:              Optional[dict] = None
    # mode "song": {"song": what to sing, "instructions": shown to the student}; both optional
    song:               Optional[dict] = None


@router.post("/events")
async def create_event(token: str, req: CreateEventRequest):
    prof = _auth(token)
    if (req.mode or "").strip().lower() == "voice":
        return _create_voice_event(prof, req)
    if (req.mode or "").strip().lower() == "song":
        return _create_song_event(prof, req)

    if req.question_types:
        counts = {t: max(0, min(30, int(req.question_types.get(t, 0) or 0))) for t in question_gen.TYPES}
    else:
        counts = {"mcq": max(1, min(50, req.num_questions)), "fill_blank": 0, "match": 0}
    if not 1 <= sum(counts.values()) <= 50:
        raise HTTPException(400, "Choose between 1 and 50 questions in total.")
    marks_per_question = max(1, min(100, req.marks_per_question))
    mode = (req.mode or "unguided").strip().lower()
    if mode not in MODES:
        raise HTTPException(400, "Choose Exam or Preparation.")
    type_marks = {t: max(1, min(100, int((req.type_marks or {}).get(t) or marks_per_question)))
                  for t in question_gen.TYPES}
    pid = req.progress_id
    _set_event_progress(pid, "reading")

    upload_ids = list(dict.fromkeys([u for u in (req.upload_ids or ([req.upload_id] if req.upload_id else [])) if u]))
    if not upload_ids:
        raise HTTPException(400, "Choose at least one content item.")
    if len(upload_ids) > 10:
        raise HTTPException(400, "Choose at most 10 content items.")

    conn = get_conn()
    try:
        uploads = content_library.library_uploads(conn, upload_ids, prof["school_id"])
    except HTTPException:
        conn.close()
        raise
    pending = [u["display_name"] or u["filename"] for u in uploads if not u["okf_ready"]]
    if pending:
        conn.close()
        raise HTTPException(400, f"Still processing: {', '.join(pending)}. Please wait until it's ready.")

    # Chapters: a set for each item where only some of them were ticked
    wanted, part_of = set(req.module_ids or []), {}
    for u in uploads:
        chapters = modules.of_upload(conn, u["id"])
        ticked = [m for m in chapters if m["id"] in wanted]
        wanted -= {m["id"] for m in ticked}
        if ticked and len(ticked) < len(chapters):
            part_of[u["id"]] = ticked
    if wanted:
        conn.close()
        raise HTTPException(404, "One of the chosen modules no longer exists. Refresh the page.")

    # Merge the chosen items' knowledge graphs and notes (each batch of questions gets the notes it needs)
    from ..services.prep_service import _load_source_text
    graph, sources = {"nodes": [], "edges": []}, []
    for u in uploads:
        if u["id"] in part_of:                 # only these chapters: work from the book's own text for them
            chapters = [(modules.name(m), m["body"]) for m in part_of[u["id"]]]
            graph["nodes"] += [{"title": name} for name, _ in chapters]
            sources.append(question_bank.source_of(chapters))
            continue
        g = None
        if u["graph_path"] and Path(u["graph_path"]).exists():
            try:
                g = json.load(open(u["graph_path"]))
            except Exception:
                g = None
        if g and g.get("nodes"):
            graph["nodes"] += g.get("nodes", [])
            graph["edges"] += g.get("edges", [])
        summary = ""
        if u["graph_path"]:
            sp = Path(u["graph_path"]).parent / "knowledge-graph-summary.md"
            if sp.exists():
                summary = sp.read_text()
        # The concept notes are the best source; the summary also holds outline text
        # (node ids, "suggested viva path") that leads to questions about the document.
        text = (_load_source_text(dict(u)) or summary or "").strip()
        if text:
            title = u["display_name"] or u["filename"]
            sources.append(f"=== {title} ===\n{text}" if len(uploads) > 1 else text)
    if not graph["nodes"]:
        conn.close()
        _set_event_progress(pid, "failed")
        raise HTTPException(500, "Knowledge graph missing for this content; cannot build questions.")
    source = "\n\n".join(sources)

    # Steer away from questions already used in earlier tests on any of these items
    earlier = []
    for r in conn.execute("SELECT upload_id, upload_ids, questions_json FROM viva_events WHERE questions_json IS NOT NULL").fetchall():
        if set(content_library.event_upload_ids(r)) & set(upload_ids):
            try:
                earlier.extend(json.loads(r["questions_json"]))
            except Exception:
                pass
    questions = await question_gen.generate_paper(
        hermes_client, graph, source, counts,
        on_progress=lambda stage, info: _set_event_progress(pid, stage, 0, **info),
        avoid=earlier, stats=(gen_stats := {}),
    )
    if not questions:
        _set_event_progress(pid, "failed")
        conn.close()
        if gen_stats.get("daily_limit"):
            raise HTTPException(503, "The AI service has used up today's requests, so no new questions can be written. Try again tomorrow.")
        raise HTTPException(502, "Could not generate questions from this content. Please try again.")

    _set_event_progress(pid, "saving")
    for q in questions:
        q["marks"] = type_marks[question_gen.qtype(q)]
    total_marks = question_gen.paper_total(questions)
    made = {t: sum(1 for q in questions if question_gen.qtype(q) == t) for t in question_gen.TYPES}
    event_id     = str(uuid.uuid4())
    now          = datetime.utcnow().isoformat()
    max_students = max(1, min(200, req.max_students))

    conn.execute(
        """INSERT INTO viva_events
           (id,professor_id,upload_id,title,event_date,start_time,end_time,status,max_students,
            num_questions,marks_per_question,questions_json,question_types,type_marks,total_marks,upload_ids,mode,created_at,module_ids)
           VALUES (?,?,?,?,?,?,?,'scheduled',?,?,?,?,?,?,?,?,?,?,?)""",
        (event_id, prof["id"], upload_ids[0], req.title,
         req.event_date or now[:10], req.start_time or "", req.end_time or "", max_students,
         len(questions), marks_per_question, json.dumps(questions), json.dumps(made),
         json.dumps(type_marks), total_marks, json.dumps(upload_ids), mode, now,
         json.dumps([m["id"] for ms in part_of.values() for m in ms]) if part_of else None),
    )
    conn.commit()
    conn.close()
    _set_event_progress(pid, "done", generated=len(questions))
    return {
        "event_id":           event_id,
        "num_questions":      len(questions),
        "question_types":     made,
        "requested":          counts,
        "marks_per_question": marks_per_question,
        "type_marks":         type_marks,
        "total_marks":        total_marks,
        "mode":               mode,
        # questions that overlap an earlier test on this content (only used when no fresh ones were left)
        "reused_from_earlier": gen_stats.get("reused_from_earlier", 0),
    }


def _event_marks(e) -> tuple[dict, float]:
    """(marks per question of each type, paper total) — older events use one value for all."""
    keys = e.keys()
    mpq = (e["marks_per_question"] if "marks_per_question" in keys and e["marks_per_question"] else 1)
    tm = None
    try:
        if "type_marks" in keys and e["type_marks"]:
            tm = json.loads(e["type_marks"])
    except Exception:
        tm = None
    tm = tm or {t: mpq for t in question_gen.TYPES}
    if "total_marks" in keys and e["total_marks"] is not None:
        total = e["total_marks"]
    else:
        n = e["num_questions"] if "num_questions" in keys and e["num_questions"] else 10
        total = n * mpq
    if total == int(total):
        total = int(total)
    return tm, total


# voice: singing assessment on the Gurusish Music Platform. song: recorded in Pariksha's music recorder
MODES = ("unguided", "guided", "voice", "song")


def mode_of(e) -> str:
    m = e["mode"] if "mode" in e.keys() else None
    return m if m in MODES else "unguided"


def _types_of(e) -> dict:
    """Question-type counts for an event (older events are all MCQ)."""
    try:
        if "question_types" in e.keys() and e["question_types"]:
            return json.loads(e["question_types"])
    except Exception:
        pass
    n = e["num_questions"] if "num_questions" in e.keys() and e["num_questions"] else 10
    return {"mcq": n, "fill_blank": 0, "match": 0}


@router.get("/events")
async def list_events(token: str):
    prof = _auth(token)
    conn = get_conn()
    events = conn.execute(
        "SELECT * FROM viva_events WHERE professor_id=? ORDER BY event_date DESC, start_time DESC, created_at DESC",
        (prof["id"],)
    ).fetchall()
    out = []
    for e in events:
        roster_count = conn.execute(
            "SELECT COUNT(*) FROM event_students WHERE event_id=?", (e["id"],)
        ).fetchone()[0]
        done = conn.execute(
            "SELECT COUNT(*) FROM viva_sessions WHERE event_id=? AND session_status='completed'",
            (e["id"],)
        ).fetchone()[0]

        out.append({
            "event_id":     e["id"],
            "title":        e["title"],
            "upload_id":    e["upload_id"],
            "content_name": content_library.content_names(conn, e),
            "upload_ids":   content_library.event_upload_ids(e),
            "event_date":   e["event_date"],
            "start_time":   e["start_time"],
            "end_time":     e["end_time"],
            "status":       e["status"],
            "max_students": e["max_students"] if "max_students" in e.keys() else 10,
            "num_questions":      e["num_questions"] if "num_questions" in e.keys() and e["num_questions"] else 10,
            "question_types":     _types_of(e),
            "marks_per_question": e["marks_per_question"] if "marks_per_question" in e.keys() and e["marks_per_question"] else 1,
            "type_marks":   _event_marks(e)[0],
            "total_marks":  _event_marks(e)[1],
            "mode":         mode_of(e),
            "voice":        voice_config_of(e),
            "song":         song_config_of(e),
            "roster_count": roster_count,
            "completed":    done,
            "created_at":   e["created_at"],
        })
    conn.close()
    return out


@router.get("/events/{event_id}")
async def get_event(event_id: str, token: str):
    prof = _auth(token)
    conn = get_conn()
    event = conn.execute(
        "SELECT * FROM viva_events WHERE id=? AND professor_id=?",
        (event_id, prof["id"])
    ).fetchone()
    if not event:
        conn.close()
        raise HTTPException(404, "Event not found")

    slots = conn.execute(
        """SELECT es.*, s.name AS student_name, s.roll_number
           FROM event_slots es
           LEFT JOIN students s ON s.id = es.student_id
           WHERE es.event_id=? ORDER BY es.slot_index""",
        (event_id,)
    ).fetchall()

    roster = conn.execute(
        "SELECT * FROM event_students WHERE event_id=? ORDER BY roll_number",
        (event_id,)
    ).fetchall()

    conn.close()
    return {
        "event_id":   event["id"],
        "title":      event["title"],
        "event_date": event["event_date"],
        "start_time": event["start_time"],
        "end_time":   event["end_time"],
        "status":     event["status"],
        "upload_id":  event["upload_id"],
        "slots":      [dict(s) for s in slots],
        "roster":     [dict(r) for r in roster],
    }


# ── course-completion certificates ────────────────────────────

def certificate_code(session_id: str) -> str:
    """A short, stable ID printed on a certificate (the same attempt always gets the same code)."""
    secret = os.getenv("TOKEN_SECRET", "viva-secret-2026")
    h = hashlib.sha256(f"certificate:{session_id}:{secret}".encode()).hexdigest().upper()
    return f"PRK-{h[:4]}-{h[4:8]}"


def certificate_eligible(e, total, school_id) -> bool:
    """Whether a finished attempt with these marks earns a certificate at this school."""
    st = _certificate_settings(school_id)
    if not st["enabled"] or total is None:
        return False
    max_marks = float(_event_marks(e)[1] or 0)
    return bool(max_marks) and float(total) / max_marks * 100 >= st["min_pct"]


def build_certificates(e, school_id, teacher_name: str, roll: Optional[str] = None) -> dict:
    """Certificates for students who completed test `e` at or above the school's minimum score
    (403 when the super admin hasn't switched certificates on for the school). `roll` limits
    it to one student. Shared by the teacher and student endpoints."""
    settings = _certificate_settings(school_id)
    if not settings["enabled"]:
        raise HTTPException(403, "Certificates aren't switched on for this school.")
    max_marks = float(_event_marks(e)[1] or 0)
    conn = get_conn()
    rows = conn.execute(
        """SELECT s.id AS session_id, s.student_id, s.end_time, s.start_time, m.total, m.grade,
                  COALESCE(es.name, st.name, s.student_id) AS name
           FROM viva_sessions s
           JOIN marks m ON m.session_id = s.id
           LEFT JOIN event_students es ON es.event_id = s.event_id AND es.roll_number = s.student_id
           LEFT JOIN students st ON st.id = s.student_id
           WHERE s.event_id=? AND s.session_status='completed' AND m.total IS NOT NULL
           ORDER BY s.student_id""", (e["id"],)).fetchall()
    content = content_library.content_names(conn, e, with_modules=False)
    conn.close()
    school = _school(school_id)
    certs, below = [], 0
    for r in rows:
        if roll and r["student_id"] != roll.strip().upper():
            continue
        total = float(r["total"])
        pct = round(total / max_marks * 100, 1) if max_marks else 0
        if pct < settings["min_pct"]:
            below += 1
            continue
        certs.append({
            "roll_number": r["student_id"], "name": r["name"],
            "marks": int(total) if total == int(total) else total,
            "max_marks": int(max_marks) if max_marks == int(max_marks) else max_marks,
            "percentage": pct, "grade": r["grade"],
            "completed_at": r["end_time"] or r["start_time"],
            "certificate_id": certificate_code(r["session_id"]),
        })
    return {
        "event_id": e["id"], "test_title": e["title"], "course": content, "test_date": e["event_date"],
        "teacher_name": teacher_name,
        "school_name": school.get("name", ""), "school_city": school.get("city", ""), "school_code": school.get("code", ""),
        "min_pct": settings["min_pct"], "below_minimum": below,
        "certificates": certs,
    }


@router.get("/events/{event_id}/certificates")
async def event_certificates(event_id: str, token: str, roll: Optional[str] = None):
    """The teacher's certificates for one of their tests."""
    prof = _auth(token)
    if not _certificate_settings(prof["school_id"])["enabled"]:
        raise HTTPException(403, "Certificates aren't switched on for your school. Ask your super admin.")
    conn = get_conn()
    e = conn.execute("SELECT * FROM viva_events WHERE id=? AND professor_id=?", (event_id, prof["id"])).fetchone()
    conn.close()
    if not e:
        raise HTTPException(404, "Event not found")
    return build_certificates(e, prof["school_id"], prof["display_name"], roll)


# ── edit the generated question paper ─────────────────────────

class QuestionsUpdate(BaseModel):
    questions: list


def _attempt_counts(conn, event_id: str) -> tuple[int, int]:
    started = conn.execute("SELECT COUNT(*) FROM viva_sessions WHERE event_id=?", (event_id,)).fetchone()[0]
    done = conn.execute("SELECT COUNT(*) FROM viva_sessions WHERE event_id=? AND session_status='completed'",
                        (event_id,)).fetchone()[0]
    return started, done


@router.get("/events/{event_id}/questions")
async def get_event_questions(event_id: str, token: str):
    """The full paper, answers included, for the teacher to review and edit."""
    prof = _auth(token)
    conn = get_conn()
    e = conn.execute("SELECT * FROM viva_events WHERE id=? AND professor_id=?", (event_id, prof["id"])).fetchone()
    if not e:
        conn.close()
        raise HTTPException(404, "Event not found")
    started, done = _attempt_counts(conn, event_id)
    conn.close()
    type_marks, _ = _event_marks(e)
    mpq = e["marks_per_question"] or 1
    questions = json.loads(e["questions_json"]) if e["questions_json"] else []
    for q in questions:
        q.setdefault("type", "mcq")
        q.setdefault("marks", type_marks.get(q["type"], mpq))
    return {"event_id": e["id"], "title": e["title"], "mode": mode_of(e),
            "questions": questions, "attempts_started": started, "attempts_completed": done}


@router.put("/events/{event_id}/questions")
async def update_event_questions(event_id: str, req: QuestionsUpdate, token: str):
    """Replace the paper with the teacher's edited version. Attempts already started keep the
    copy they began with; students who start after this get the new paper."""
    prof = _auth(token)
    if not req.questions:
        raise HTTPException(400, "A test needs at least one question.")
    if len(req.questions) > 200:
        raise HTTPException(400, "A test can have at most 200 questions.")
    clean, problems = [], []
    for i, raw in enumerate(req.questions, 1):
        q, why = question_gen.validate_edited(raw)
        if q:
            clean.append(q)
        else:
            problems.append(f"Question {i} {why}.")
    if problems:
        raise HTTPException(400, " ".join(problems[:5]) + (" …" if len(problems) > 5 else ""))
    conn = get_conn()
    e = conn.execute("SELECT * FROM viva_events WHERE id=? AND professor_id=?", (event_id, prof["id"])).fetchone()
    if not e:
        conn.close()
        raise HTTPException(404, "Event not found")
    counts = {t: sum(1 for q in clean if question_gen.qtype(q) == t) for t in question_gen.TYPES}
    total = question_gen.paper_total(clean)
    conn.execute("UPDATE viva_events SET questions_json=?, num_questions=?, question_types=?, total_marks=? WHERE id=?",
                 (json.dumps(clean), len(clean), json.dumps(counts), total, event_id))
    conn.commit()
    started, done = _attempt_counts(conn, event_id)
    conn.close()
    return {"ok": True, "num_questions": len(clean), "total_marks": total, "question_types": counts,
            "attempts_started": started}


@router.delete("/events/{event_id}")
async def delete_event(event_id: str, token: str):
    prof = _auth(token)
    conn = get_conn()
    event = conn.execute(
        "SELECT * FROM viva_events WHERE id=? AND professor_id=?", (event_id, prof["id"])
    ).fetchone()
    if not event:
        conn.close()
        raise HTTPException(404, "Event not found")
    # The test's attempts go with it (marks, integrity log, sessions), as the UI warns
    sessions = "SELECT id FROM viva_sessions WHERE event_id=?"
    logs = [r["question_log"] for r in conn.execute("SELECT question_log FROM viva_sessions WHERE event_id=?", (event_id,)).fetchall()]
    conn.execute(f"DELETE FROM marks         WHERE session_id IN ({sessions})", (event_id,))
    conn.execute(f"DELETE FROM integrity_log WHERE session_id IN ({sessions})", (event_id,))
    conn.execute("DELETE FROM viva_sessions  WHERE event_id=?", (event_id,))
    conn.execute("DELETE FROM queue          WHERE event_id=?", (event_id,))
    conn.execute("DELETE FROM event_slots    WHERE event_id=?", (event_id,))
    conn.execute("DELETE FROM event_students WHERE event_id=?", (event_id,))
    conn.execute("DELETE FROM viva_events    WHERE id=?",       (event_id,))
    conn.commit()
    conn.close()
    from .recorder import remove_for_logs
    remove_for_logs(logs)                                    # and so do students' recordings
    return {"ok": True}


# ═══════════════════════════════════════════════════════════
#  EMAIL HELPER
# ═══════════════════════════════════════════════════════════

def _send_viva_notifications(event: dict, students: list[dict]):
    """Send viva invite emails to students who have an email address in the roster."""
    smtp_host = os.getenv("EMAIL_SMTP_HOST", "")
    smtp_port = int(os.getenv("EMAIL_SMTP_PORT", "587"))
    sender    = os.getenv("EMAIL_ADDRESS", "")
    password  = os.getenv("EMAIL_PASSWORD", "")
    app_url   = os.getenv("APP_URL", "http://localhost:7860")

    if not (smtp_host and sender and password):
        log.info("Email not configured — skipping notifications (set EMAIL_SMTP_HOST, EMAIL_ADDRESS, EMAIL_PASSWORD in .env)")
        return

    date_str  = event.get("event_date", "")
    start_str = event.get("start_time", "")
    end_str   = event.get("end_time",   "")
    title     = event.get("title",      "Viva Examination")

    sent, failed = 0, 0
    try:
        server = smtplib.SMTP(smtp_host, smtp_port, timeout=10)
        server.starttls()
        server.login(sender, password)

        for s in students:
            try:
                msg = MIMEMultipart("alternative")
                msg["Subject"] = f"[Viva] You are scheduled: {title}"
                msg["From"]    = sender
                msg["To"]      = s["email"]

                body_html = f"""
<html><body style="font-family:Arial,sans-serif;color:#222;max-width:560px;margin:auto">
  <h2 style="color:#1e40af">Viva Examination Scheduled</h2>
  <p>Dear <strong>{s['name']}</strong> (Roll No: <strong>{s['roll']}</strong>),</p>
  <p>You have been scheduled for the following viva examination:</p>
  <table style="border-collapse:collapse;width:100%;margin:16px 0">
    <tr><td style="padding:8px;font-weight:bold;background:#f0f4ff;border:1px solid #c7d2fe">Event</td>
        <td style="padding:8px;border:1px solid #c7d2fe">{title}</td></tr>
    <tr><td style="padding:8px;font-weight:bold;background:#f0f4ff;border:1px solid #c7d2fe">Date</td>
        <td style="padding:8px;border:1px solid #c7d2fe">{date_str}</td></tr>
    <tr><td style="padding:8px;font-weight:bold;background:#f0f4ff;border:1px solid #c7d2fe">Time</td>
        <td style="padding:8px;border:1px solid #c7d2fe">{start_str} – {end_str}</td></tr>
    <tr><td style="padding:8px;font-weight:bold;background:#f0f4ff;border:1px solid #c7d2fe">Roll No.</td>
        <td style="padding:8px;border:1px solid #c7d2fe">{s['roll']}</td></tr>
  </table>
  <p>Click the link below to join your viva during the scheduled time:</p>
  <p style="text-align:center;margin:24px 0">
    <a href="{app_url}" style="background:#1e40af;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:bold">Join Viva →</a>
  </p>
  <p style="color:#666;font-size:13px">Enter your roll number <strong>{s['roll']}</strong> and your name when prompted.<br>
  Make sure you join during the scheduled time window.</p>
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
  <p style="color:#999;font-size:12px">This is an automated message from the Pariksha.</p>
</body></html>"""

                msg.attach(MIMEText(body_html, "html"))
                server.sendmail(sender, s["email"], msg.as_string())
                sent += 1
            except Exception as exc:
                log.warning("Failed to send to %s: %s", s["email"], exc)
                failed += 1

        server.quit()
    except Exception as exc:
        log.error("SMTP connection failed: %s", exc)

    log.info("Viva notifications: %d sent, %d failed", sent, failed)


# ═══════════════════════════════════════════════════════════
#  STUDENT ROSTER
# ═══════════════════════════════════════════════════════════

@router.post("/events/{event_id}/roster")
async def upload_roster(
    event_id: str,
    token: str = Form(...),
    file: UploadFile = File(...),
):
    prof = _auth(token)
    conn = get_conn()
    event = conn.execute(
        "SELECT * FROM viva_events WHERE id=? AND professor_id=?", (event_id, prof["id"])
    ).fetchone()
    if not event:
        conn.close()
        raise HTTPException(404, "Event not found")

    raw  = await file.read()
    text = raw.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    now  = datetime.utcnow().isoformat()

    conn.execute("DELETE FROM event_students WHERE event_id=?", (event_id,))
    students_to_notify = []
    sci_notation_rows = []
    added = 0
    for row_num, row in enumerate(reader, start=2):
        roll = (row.get("roll_number") or row.get("Roll Number") or
                row.get("Roll") or row.get("roll") or row.get("email") or row.get("Email") or "").strip().upper()
        name = (row.get("name") or row.get("Name") or "").strip()
        email = ""  # No email collected
        if not roll:
            continue
        if lms_login.is_lms_email(roll):      # an LMS student, added by the email they sign in with
            roll, name = lms_login.student_for_email(conn, roll, name, prof["school_id"])
        # Detect scientific notation (Excel converts long numbers like 202312345678 → 7.15523E+11)
        if re.match(r'^[\d.]+E[+\-]\d+$', roll, re.IGNORECASE):
            sci_notation_rows.append(f"Row {row_num}: '{roll}' (name: {name or 'unknown'})")
            continue
        conn.execute(
            "INSERT INTO event_students (id,event_id,roll_number,name,email,added_at) VALUES (?,?,?,?,?,?)",
            (str(uuid.uuid4()), event_id, roll, name, email, now),
        )
        added += 1
        # Rostered students belong to the teacher's school, so its admins see them straight away
        if conn.execute("SELECT 1 FROM students WHERE id=?", (roll,)).fetchone():
            conn.execute("UPDATE students SET school_id=?, roster_uploaded=TRUE WHERE id=? AND school_id IS NULL",
                         (prof["school_id"], roll))
        else:
            conn.execute(
                "INSERT INTO students (id,roll_number,name,master_folder,total_uploads,created_at,roster_uploaded,school_id) "
                "VALUES (?,?,?,?,0,?,TRUE,?)",
                (roll, roll, name or roll, "", now, prof["school_id"]),
            )
        if email:
            students_to_notify.append({"roll": roll, "name": name, "email": email})

    conn.commit()

    # Fetch event details for the notification email
    event_info = conn.execute("SELECT * FROM viva_events WHERE id=?", (event_id,)).fetchone()
    conn.close()

    # Send email notifications in background (best-effort, never blocks)
    # Email notifications disabled
    # if students_to_notify and event_info:
    #     _send_viva_notifications(dict(event_info), students_to_notify)

    result = {"added": added, "notified": len(students_to_notify)}
    if sci_notation_rows:
        result["warning"] = (
            "Some roll numbers were skipped because Excel converted them to scientific notation "
            f"(e.g. 202312345678 → 7.15523E+11), which loses digits. "
            "To fix: in Excel/Google Sheets, format the roll_number column as 'Text' (not General/Number) "
            "before saving as CSV. Skipped rows: " + "; ".join(sci_notation_rows)
        )
        result["skipped"] = len(sci_notation_rows)
    return result


# ═══════════════════════════════════════════════════════════
#  EXCEL / CSV EXPORT
# ═══════════════════════════════════════════════════════════

def _owned_event(event_id: str, prof: dict):
    conn = get_conn()
    event = conn.execute(
        "SELECT * FROM viva_events WHERE id=? AND professor_id=?", (event_id, prof["id"])
    ).fetchone()
    conn.close()
    if not event:
        raise HTTPException(404, "Event not found")
    return event


@router.get("/events/{event_id}/results")
async def get_event_results(event_id: str, token: str):
    """Return all roster students with statuses and marks for a teacher's event."""
    return event_results(_owned_event(event_id, _auth(token)))


def event_results(event) -> dict:
    """Roster students with statuses and marks — shared by the teacher and admin views."""
    # Run no show checks first to update database status
    from .student import run_no_show_checks, _local_now
    run_no_show_checks()

    event_id = event["id"]
    conn = get_conn()
    rows = conn.execute("""
        SELECT es.roll_number, es.name AS student_name,
               slots.id AS slot_id, slots.slot_start, slots.slot_end, 
               COALESCE(slots.status, 'not_booked') AS slot_status,
               vs.id AS session_id, vs.session_status, vs.completed, vs.question_log,
               m.knowledge, m.understanding, m.application, m.total, m.grade, m.overall_comment
        FROM event_students es
        LEFT JOIN event_slots slots ON slots.event_id = es.event_id AND slots.student_id = es.roll_number
        LEFT JOIN viva_sessions vs ON (vs.slot_id = slots.id) OR (vs.event_id = es.event_id AND vs.student_id = es.roll_number)
        LEFT JOIN marks m ON m.session_id = vs.id
        WHERE es.event_id = ?
    """, (event_id,)).fetchall()
    conn.close()

    results_map = {}
    now_dt = _local_now()
    
    for r in rows:
        roll = r["roll_number"]
        name = r["student_name"]
        status = "Not Booked"
        k, u, a, tot, gr = "-", "-", "-", "-", "-"
        slot_str = "—"
        
        if r["slot_start"] and r["slot_end"]:
            slot_str = f"{r['slot_start']}–{r['slot_end']}"
            
        slot_status = r["slot_status"]
        
        is_passed = False
        if r["slot_start"] and r["slot_end"]:
            try:
                start_str = f"{event['event_date']} {r['slot_start']}"
                end_str = f"{event['event_date']} {r['slot_end']}"
                dt_start = datetime.strptime(start_str, "%Y-%m-%d %H:%M")
                dt_end = datetime.strptime(end_str, "%Y-%m-%d %H:%M")
                if dt_end <= dt_start:
                    dt_end += timedelta(days=1)
                if now_dt > dt_end:
                    is_passed = True
            except:
                pass
                
        if r["total"] is not None or r["completed"] == 1 or r["session_status"] == "completed" or slot_status == "completed":
            status = "Completed"
            k = r["knowledge"] if r["knowledge"] is not None else 0
            u = r["understanding"] if r["understanding"] is not None else 0
            a = r["application"] if r["application"] is not None else 0
            tot = r["total"] if r["total"] is not None else 0
            gr = r["grade"] if r["grade"] else "F"
        elif is_passed:
            status = "No Show"
            k, u, a, tot, gr = 0, 0, 0, 0, "Absent"
        elif r["session_status"] == "active" or slot_status == "in_progress":
            status = "In Progress"
            k, u, a, tot, gr = "-", "-", "-", "Live", "-"
        elif slot_status == "no_show":
            status = "No Show"
            k, u, a, tot, gr = 0, 0, 0, 0, "Absent"
        elif slot_status == "booked":
            status = "Pending"
        else:
            status = "Not Attempted"

        _ekeys = event.keys()
        _nq   = (event["num_questions"] if "num_questions" in _ekeys and event["num_questions"] else 10)
        _mpq  = (event["marks_per_question"] if "marks_per_question" in _ekeys and event["marks_per_question"] else 1)
        max_marks = _event_marks(event)[1]

        # Answer breakdown for the per-student chart
        breakdown = None
        if status == "Completed":
            try:
                qlog = json.loads(r["question_log"] or "[]")
            except Exception:
                qlog = []
            if qlog:
                def _chosen(q):
                    if "student_answer" in q:          # current log format, any question type
                        return q.get("student_answer")
                    if q.get("selected_index") is not None and q.get("options"):
                        return q["options"][q["selected_index"]]
                    return None
                correct_n    = sum(1 for q in qlog if q.get("is_correct"))
                unanswered_n = sum(1 for q in qlog if not q.get("is_correct") and _chosen(q) is None)
                breakdown = {
                    "correct": correct_n,
                    "wrong": len(qlog) - correct_n - unanswered_n,
                    "unanswered": unanswered_n,
                    "questions": [{
                        "number":   q.get("question_number"),
                        "type":     q.get("type", "mcq"),
                        "question": q.get("question", ""),
                        "chosen":   _chosen(q),
                        "correct_option": q.get("correct_answer") or q.get("correct_option", ""),
                        "is_correct": bool(q.get("is_correct")),
                        "marks_awarded": q.get("marks_awarded"),
                        "max_marks": q.get("max_marks"),
                        "pairs":    q.get("pairs"),
                        "voice":    q.get("voice"),
                        "song":     q.get("song"),
                    } for q in qlog],
                }
            elif isinstance(tot, (int, float)):
                # Older attempts saved only the score — derive the counts from it
                correct_n = int(tot) // max(1, _mpq)
                breakdown = {"correct": correct_n, "wrong": max(0, _nq - correct_n),
                             "unanswered": 0, "questions": None}

        row_data = {
            "breakdown": breakdown,
            "roll_number": roll,
            "student_name": name,
            "topic": event["title"],
            "slot": slot_str,
            "status": status,
            "knowledge": k,
            "understanding": u,
            "application": a,
            "total": tot,            # marks obtained (MCQ) — out of max_marks below
            "max_marks": max_marks,
            "grade": gr
        }

        status_priority = {
            "Completed": 4,
            "In Progress": 3,
            "Pending": 2,
            "No Show": 1,
            "Not Booked": 0,
            "Not Attempted": 0
        }
        
        if roll not in results_map:
            results_map[roll] = row_data
        else:
            existing = results_map[roll]
            if status_priority[status] > status_priority[existing["status"]]:
                results_map[roll] = row_data
                
    return {
        "event_id": event_id,
        "title":    event["title"],
        "results":  list(results_map.values()),
    }


@router.get("/events/{event_id}/export")
async def export_marks(event_id: str, token: str):
    return export_event(_owned_event(event_id, _auth(token)))


def export_event(event):
    """Excel (or CSV fallback) of an event's results — shared by the teacher and admin views."""
    # Run no show checks first to update database status
    from .student import run_no_show_checks, _local_now
    run_no_show_checks()

    event_id = event["id"]
    conn = get_conn()
    rows = conn.execute("""
        SELECT es.roll_number, es.name AS student_name,
               slots.id AS slot_id, slots.slot_start, slots.slot_end, 
               COALESCE(slots.status, 'not_booked') AS slot_status,
               vs.id AS session_id, vs.session_status, vs.completed, vs.completion_time,
               m.knowledge, m.understanding, m.application, m.total, m.grade, m.overall_comment
        FROM event_students es
        LEFT JOIN event_slots slots ON slots.event_id = es.event_id AND slots.student_id = es.roll_number
        LEFT JOIN viva_sessions vs ON (vs.slot_id = slots.id) OR (vs.event_id = es.event_id AND vs.student_id = es.roll_number)
        LEFT JOIN marks m ON m.session_id = vs.id
        WHERE es.event_id = ?
    """, (event_id,)).fetchall()
    conn.close()

    results_map = {}
    now_dt = _local_now()
    
    for r in rows:
        roll = r["roll_number"]
        name = r["student_name"]
        status = "Not Booked"
        k, u, a, tot, gr = 0, 0, 0, 0, "F"
        remarks = "No slot booked"
        time_slot = "—"
        
        if r["slot_start"] and r["slot_end"]:
            time_slot = f"{r['slot_start']}–{r['slot_end']}"
            
        slot_status = r["slot_status"]
        
        is_passed = False
        if r["slot_start"] and r["slot_end"]:
            try:
                start_str = f"{event['event_date']} {r['slot_start']}"
                end_str = f"{event['event_date']} {r['slot_end']}"
                dt_start = datetime.strptime(start_str, "%Y-%m-%d %H:%M")
                dt_end = datetime.strptime(end_str, "%Y-%m-%d %H:%M")
                if dt_end <= dt_start:
                    dt_end += timedelta(days=1)
                if now_dt > dt_end:
                    is_passed = True
            except:
                pass
                
        if r["total"] is not None or r["completed"] == 1 or r["session_status"] == "completed" or slot_status == "completed":
            status = "Completed"
            k = r["knowledge"] if r["knowledge"] is not None else 0
            u = r["understanding"] if r["understanding"] is not None else 0
            a = r["application"] if r["application"] is not None else 0
            tot = r["total"] if r["total"] is not None else 0
            gr = r["grade"] if r["grade"] else "F"
            comp_time = r["completion_time"] or "completed time"
            if "T" in comp_time:
                comp_time = comp_time.replace("T", " ").split(".")[0]
            remarks = f"Viva completed on {comp_time}"
        elif is_passed:
            status = "Absent - No Show"
            k, u, a, tot, gr = 0, 0, 0, 0, "F"
            remarks = f"Booked slot {r['slot_start']}-{r['slot_end']} but did not attend/complete"
        elif r["session_status"] == "active" or slot_status == "in_progress":
            status = "Pending"
            k, u, a, tot, gr = "-", "-", "-", "-", "-"
            remarks = "Viva in progress (live)"
        elif slot_status == "no_show":
            status = "Absent - No Show"
            k, u, a, tot, gr = 0, 0, 0, 0, "F"
            remarks = f"Booked slot {r['slot_start']}-{r['slot_end']} but did not attend"
        elif slot_status == "booked":
            status = "Pending"
            k, u, a, tot, gr = "-", "-", "-", "-", "-"
            remarks = f"Slot scheduled for {event['event_date']} {r['slot_start']}"
            
        row_data = {
            "roll_number": roll,
            "name": name,
            "topic": event["title"],
            "slot_date": event["event_date"],
            "slot_time": time_slot,
            "status": status,
            "knowledge": k,
            "understanding": u,
            "application": a,
            "total": tot,
            "grade": gr,
            "remarks": remarks
        }
        
        status_priority = {
            "Completed": 4,
            "Pending": 3,
            "Absent - No Show": 2,
            "Not Booked": 1
        }
        
        if roll not in results_map:
            results_map[roll] = row_data
        else:
            existing = results_map[roll]
            if status_priority[status] > status_priority[existing["status"]]:
                results_map[roll] = row_data
                
    results = list(results_map.values())

    def sort_key(x):
        order = {
            "Completed": 0,
            "Pending": 1,
            "Absent - No Show": 2,
            "Not Booked": 3
        }
        return order.get(x["status"], 4)
        
    results.sort(key=sort_key)

    title_str = event["title"]
    date_str  = event["event_date"]

    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment
        from openpyxl.utils import get_column_letter

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Results"

        ws.merge_cells("A1:L1")
        c = ws["A1"]
        c.value     = f"Viva Results — {title_str} — {test_type_name(event)}  ({date_str}  {event['start_time']}–{event['end_time']})"
        c.font      = Font(bold=True, size=13, color="FFFFFF")
        c.fill      = PatternFill("solid", fgColor="1E3A8A")
        c.alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[1].height = 28

        headers = ["Roll Number", "Name", "Topic", "Slot Date", "Slot Time",
                   "Status", "Knowledge (0-10)", "Understanding (0-10)", "Application (0-10)",
                   f"Marks (out of {_event_marks(event)[1]})", "Grade", "Remarks"]
        hdr_fill = PatternFill("solid", fgColor="2563EB")
        for ci, h in enumerate(headers, 1):
            cell        = ws.cell(row=2, column=ci, value=h)
            cell.font   = Font(bold=True, color="FFFFFF", size=11)
            cell.fill   = hdr_fill
            cell.alignment = Alignment(horizontal="center")
        ws.row_dimensions[2].height = 18

        completed_fill = PatternFill(fill_type=None)
        noshow_fill = PatternFill("solid", fgColor="FEE2E2")
        notbooked_fill = PatternFill("solid", fgColor="FFEDD5")
        pending_fill = PatternFill("solid", fgColor="E0F2FE")

        completed_cnt = 0
        noshow_cnt = 0
        notbooked_cnt = 0
        pending_cnt = 0

        for ri, r in enumerate(results, 3):
            vals = [
                r["roll_number"] or "—", r["name"] or "—", r["topic"],
                r["slot_date"], r["slot_time"], r["status"],
                r["knowledge"], r["understanding"], r["application"],
                r["total"], r["grade"], r["remarks"]
            ]
            row_fill = None
            if r["status"] == "Completed":
                row_fill = completed_fill
                completed_cnt += 1
            elif r["status"] == "Absent - No Show":
                row_fill = noshow_fill
                noshow_cnt += 1
            elif r["status"] == "Not Booked":
                row_fill = notbooked_fill
                notbooked_cnt += 1
            elif r["status"] == "Pending":
                row_fill = pending_fill
                pending_cnt += 1

            for ci, v in enumerate(vals, 1):
                cell = ws.cell(row=ri, column=ci, value=v)
                if row_fill:
                    cell.fill = row_fill
                cell.alignment = Alignment(horizontal="center" if ci in (1, 4, 5, 6, 7, 8, 9, 10, 11) else "left")

        sum_row = len(results) + 3
        ws.merge_cells(start_row=sum_row, start_column=1, end_row=sum_row, end_column=12)
        sum_cell = ws.cell(row=sum_row, column=1)
        sum_cell.value = f"Total: {len(results)} | Completed: {completed_cnt} | Absent: {noshow_cnt} | Not Booked: {notbooked_cnt} | Pending: {pending_cnt}"
        sum_cell.font = Font(bold=True)
        sum_fill = PatternFill("solid", fgColor="F1F5F9")
        for ci in range(1, 13):
            ws.cell(row=sum_row, column=ci).fill = sum_fill
        sum_cell.alignment = Alignment(horizontal="center")

        widths = [16, 24, 20, 13, 15, 18, 12, 14, 12, 10, 8, 45]
        for ci, w in enumerate(widths, 1):
            ws.column_dimensions[get_column_letter(ci)].width = w

        ws.freeze_panes = "A3"

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        fn = f"viva_{title_str.replace(' ','_')}_{date_str}.xlsx"
        # HTTP headers are latin-1: give an ASCII fallback plus the RFC 5987 UTF-8 name,
        # otherwise titles like "Ohm’s law" or non-English titles crash the export.
        from urllib.parse import quote
        ascii_fn = re.sub(r"[^A-Za-z0-9._-]", "_", fn)
        return StreamingResponse(
            buf,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f"attachment; filename=\"{ascii_fn}\"; filename*=UTF-8''{quote(fn)}"},
        )

    except ImportError:
        out = io.StringIO()
        w   = csv.writer(out)
        w.writerow(["Time Slot", "Roll Number", "Name",
                    "Knowledge", "Understanding", "Confidence",
                    "Presence", "Contribution", "Total", "Grade", "Status"])
        for r in rows:
            slot_start = r["slot_start"]
            slot_end = r["slot_end"]
            time_slot = f"{slot_start}-{slot_end}" if (slot_start and slot_end) else "—"
            w.writerow([
                time_slot,
                r["roll_number"] or "", r["name"] or "",
                r["knowledge"], r["understanding"], r["confidence"],
                r["application"], r["contribution"], r["total"],
                r["grade"], r["slot_status"],
            ])
        out.seek(0)
        return StreamingResponse(
            iter([out.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename=viva_{date_str}.csv"},
        )


# ═══════════════════════════════════════════════════════════
#  BACKWARD-COMPAT PIN AUTH (kept for old professor.html)
# ═══════════════════════════════════════════════════════════

class PinRequest(BaseModel):
    pin: str

@router.delete("/content/{upload_id}")
async def delete_content(upload_id: str, token: str):
    _auth(token)
    raise HTTPException(403, CONTENT_MANAGED)


@router.patch("/content/{upload_id}")
async def rename_content(upload_id: str, token: str):
    _auth(token)
    raise HTTPException(403, CONTENT_MANAGED)


@router.post("/auth")
async def auth_pin(req: PinRequest):
    if req.pin != PROFESSOR_PIN:
        raise HTTPException(403, "Invalid PIN")
    return {"ok": True}

@router.get("/dashboard")
async def dashboard(pin: str):
    if pin != PROFESSOR_PIN:
        raise HTTPException(403, "Invalid PIN")
    conn = get_conn()
    students = conn.execute("SELECT * FROM students ORDER BY created_at DESC").fetchall()
    result = []
    for s in students:
        uploads = conn.execute(
            "SELECT * FROM uploads WHERE student_id=? ORDER BY uploaded_at DESC", (s["id"],)
        ).fetchall()
        upload_list = []
        for u in uploads:
            mr = conn.execute("SELECT * FROM marks WHERE upload_id=?", (u["id"],)).fetchone()
            sr = conn.execute(
                "SELECT * FROM viva_sessions WHERE upload_id=? AND completed=TRUE ORDER BY end_time DESC LIMIT 1",
                (u["id"],)
            ).fetchone()
            upload_list.append({
                "upload_id": u["id"], "filename": u["filename"],
                "uploaded_at": u["uploaded_at"],
                "okf_ready": bool(u["okf_ready"]),
                "viva_completed": bool(u["viva_completed"]),
                "marks": dict(mr) if mr else None,
                "session": dict(sr) if sr else None,
            })
        result.append({
            "student_id": s["id"], "roll_number": s["roll_number"],
            "name": s["name"], "joined_at": s["created_at"],
            "uploads": upload_list,
        })
    conn.close()
    return result

@router.get("/transcript/{session_id}")
async def get_transcript(session_id: str, pin: str):
    if pin != PROFESSOR_PIN:
        raise HTTPException(403, "Invalid PIN")
    conn = get_conn()
    sr = conn.execute("SELECT * FROM viva_sessions WHERE id=?", (session_id,)).fetchone()
    if not sr:
        conn.close()
        raise HTTPException(404, "Session not found")
    ur = conn.execute("SELECT * FROM uploads WHERE id=?", (sr["upload_id"],)).fetchone()
    conn.close()
    if not ur or not ur["okf_bundle_path"]:
        raise HTTPException(404, "Transcript not available")
    ep = Path(ur["okf_bundle_path"]).parent / "evaluation" / "result.json"
    if not ep.exists():
        raise HTTPException(404, "Result file not found")
    import json
    with open(ep) as f:
        return json.load(f)

@router.get("/export.csv")
async def export_csv(pin: str):
    if pin != PROFESSOR_PIN:
        raise HTTPException(403, "Invalid PIN")
    conn = get_conn()
    rows = conn.execute("""
        SELECT s.roll_number, s.name, u.filename, u.uploaded_at,
               m.knowledge, m.understanding, m.confidence,
               m.application, m.contribution, m.total, m.grade,
               m.overall_comment, m.created_at as viva_date,
               vs.questions_asked, vs.tab_switch_count, vs.flagged
        FROM marks m
        JOIN students s ON s.id=m.student_id
        JOIN uploads  u ON u.id=m.upload_id
        LEFT JOIN viva_sessions vs ON vs.id=m.session_id
        ORDER BY m.created_at DESC
    """).fetchall()
    conn.close()
    out = io.StringIO()
    w   = csv.writer(out)
    w.writerow(["Roll Number","Name","File","Upload Date",
                "Knowledge","Understanding","Application",
                "Total","Grade","Questions","Tab Switches","Flagged","Comment","Date"])
    for r in rows:
        w.writerow([r["roll_number"], r["name"], r["filename"], r["uploaded_at"],
                    r["knowledge"], r["understanding"], r["application"],
                    r["total"], r["grade"],
                    r["questions_asked"] or 0, r["tab_switch_count"] or 0,
                    "Yes" if r["flagged"] else "No",
                    r["overall_comment"], r["viva_date"]])
    out.seek(0)
    return StreamingResponse(
        iter([out.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=viva_results.csv"},
    )
