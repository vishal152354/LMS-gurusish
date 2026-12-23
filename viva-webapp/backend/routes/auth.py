"""One sign-in for everyone.

The sign-in page shows a single form ("username or roll number" + "password") and never
names a role. This works out who is signing in:

1. an admin username (super, group or school admin) -> admin login
2. a teacher username                               -> teacher login
3. anything else that looks like a roll number      -> student sign-in, where the
   "password" box holds the student's full name (as the student form always asked)

Someone with a Gurusish LMS account signs in with their LMS email and password; the LMS checks
them (services/lms_login.py). Only email addresses are sent there, never usernames or roll numbers.

Staff usernames are checked first so a mistyped staff password is refused, instead of
quietly creating a student account named after the password.
"""

import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..database.db import get_conn
from ..services import lms_login
from . import admin, professor, student

router = APIRouter(prefix="/auth", tags=["auth"])

ROLL_RE = re.compile(r"^[A-Za-z0-9/-]{1,32}$")
INVALID = "Invalid username or password"


class SignIn(BaseModel):
    identifier: str
    secret: str


def _exists(table: str, username: str) -> bool:
    conn = get_conn()
    try:
        return conn.execute(f"SELECT 1 FROM {table} WHERE username=?", (username,)).fetchone() is not None
    finally:
        conn.close()


@router.post("/login")
async def sign_in(req: SignIn):
    ident = req.identifier.strip()
    if not ident or not req.secret:
        raise HTTPException(400, "Enter your username or roll number, and your password")

    is_lms = lms_login.is_lms_email(ident)
    is_admin, is_teacher = _exists("admins", ident), _exists("professors", ident)
    if is_admin or is_teacher:
        if is_admin:
            try:
                res = await admin.admin_login(admin.LoginRequest(username=ident, password=req.secret))
                return {"kind": "admin", **res}
            except HTTPException:
                if not is_teacher and not is_lms:
                    raise HTTPException(401, INVALID)
        if is_teacher:
            try:
                res = await professor.professor_login(professor.LoginRequest(username=ident, password=req.secret))
                return {"kind": "teacher", **res}
            except HTTPException:
                if not is_lms:
                    raise HTTPException(401, INVALID)
    if is_lms:
        return await lms_login.sign_in(ident, req.secret)

    name = re.sub(r"\s+", " ", req.secret).strip()
    if not ROLL_RE.match(ident) or len(name) < 2 or len(name) > 80:
        raise HTTPException(401, INVALID)
    try:
        res = await student.student_join(student.JoinRequest(roll_number=ident, name=name))
    except HTTPException as e:
        raise HTTPException(401, INVALID) if e.status_code == 401 else e
    return {"kind": "student", "roll": ident.upper(), **res}
