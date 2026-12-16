"""Face checks for the music recorder.

Same rules as the offline recorder's face_detector.py (OpenCV Haar cascades):
exactly one face, big enough, not cut off by the frame edge, both eyes visible.
Here it works on single frames the browser sends, instead of a local camera.
"""

import threading
from typing import Any

# OpenCV loads on first use, so a slow or broken OpenCV never holds up the whole backend.
cv2: Any = None
np: Any = None


def _cv():
    global cv2, np
    if cv2 is None:
        import cv2 as _cv2
        import numpy as _np
        cv2, np = _cv2, _np
    return cv2

MIN_FACE_WIDTH_RATIO = 0.20
MIN_FACE_HEIGHT_RATIO = 0.25
MIN_FACE_ASPECT_RATIO = 0.65
MAX_FACE_ASPECT_RATIO = 1.35

OK = "FULL FACE EXPOSED"
NO_FACE = "WARNING: NO FACE DETECTED - SHOW FULL FACE"
MANY_FACES = "WARNING: MORE THAN ONE FACE - ONE PERSON ONLY"
TOO_SMALL = "WARNING: FACE TOO SMALL OR HALF EXPOSED - MOVE CLOSER"
AT_EDGE = "WARNING: FACE BLOCKED BY FRAME EDGE - CENTER FULL FACE"
NO_EYES = "WARNING: BLOCKAGE OR HALF FACE - EXPOSE BOTH EYES"

GREEN = (0, 255, 0)      # BGR, as in the original
ORANGE = (0, 165, 255)

_local = threading.local()   # cascades are not thread-safe; one pair per worker thread


def _cascades():
    _cv()
    if not hasattr(_local, "face"):
        _local.face = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        _local.eye = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_eye.xml")
        if _local.face.empty() or _local.eye.empty():
            raise RuntimeError("Could not load the OpenCV face or eye detector")
    return _local.face, _local.eye


def decode(image_bytes: bytes):
    _cv()
    frame = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Not an image")
    return frame


def _valid_faces(detections, frame_shape) -> list[tuple[int, int, int, int]]:
    frame_height, frame_width = frame_shape[:2]
    candidates = []
    for x, y, w, h in detections:
        aspect = w / max(h, 1)
        if w < frame_width * MIN_FACE_WIDTH_RATIO or h < frame_height * MIN_FACE_HEIGHT_RATIO:
            continue
        if aspect < MIN_FACE_ASPECT_RATIO or aspect > MAX_FACE_ASPECT_RATIO:
            continue
        candidates.append((int(x), int(y), int(w), int(h)))

    candidates.sort(key=lambda b: b[2] * b[3], reverse=True)
    valid: list[tuple[int, int, int, int]] = []
    for x, y, w, h in candidates:
        overlaps = False
        for vx, vy, vw, vh in valid:
            ox = max(0, min(x + w, vx + vw) - max(x, vx))
            oy = max(0, min(y + h, vy + vh) - max(y, vy))
            smaller = min(w * h, vw * vh)
            if smaller > 0 and ox * oy / smaller > 0.50:
                overlaps = True
                break
        if not overlaps:
            valid.append((x, y, w, h))
    return valid


def _exposure(eye_cascade, gray, frame_shape, x, y, w, h) -> str:
    frame_height, frame_width = frame_shape[:2]
    if w < frame_width * MIN_FACE_WIDTH_RATIO or h < frame_height * MIN_FACE_HEIGHT_RATIO:
        return TOO_SMALL
    if x <= 10 or y <= 10 or x + w >= frame_width - 10 or y + h >= frame_height - 10:
        return AT_EDGE
    face_gray = gray[y:y + h, x:x + w]
    eye_region = face_gray[0:max(int(h * 0.60), 1), 0:w]
    eyes = eye_cascade.detectMultiScale(
        eye_region, scaleFactor=1.1, minNeighbors=4,
        minSize=(int(w * 0.08), int(h * 0.08)),
    )
    return OK if len(eyes) >= 2 else NO_EYES


def check(frame) -> dict:
    """Faces with their own status, plus one overall status for the frame."""
    face_cascade, eye_cascade = _cascades()
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    # The original's 100 px minimum assumes a ~640 px camera frame; scale it to this frame.
    min_side = max(40, int(100 * frame.shape[1] / 640))
    raw = face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=7, minSize=(min_side, min_side))
    faces = _valid_faces(raw, frame.shape)

    boxes = []
    for x, y, w, h in faces:
        status = _exposure(eye_cascade, gray, frame.shape, x, y, w, h)
        boxes.append({"x": x, "y": y, "w": w, "h": h, "status": status, "ok": status == OK})

    if not faces:
        overall = NO_FACE
    elif len(faces) > 1:
        overall = MANY_FACES
    else:
        overall = boxes[0]["status"]
    return {
        "width": int(frame.shape[1]), "height": int(frame.shape[0]),
        "faces": boxes, "status": overall, "ok": overall == OK,
    }


def annotated_jpeg(frame) -> tuple[bytes, dict]:
    _cv()
    """The snapshot with each face boxed in green (ok) or orange (warning), like save_snapshot."""
    result = check(frame)
    for b in result["faces"]:
        color = GREEN if b["ok"] else ORANGE
        cv2.rectangle(frame, (b["x"], b["y"]), (b["x"] + b["w"], b["y"] + b["h"]), color, 2)
    ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ok:
        raise ValueError("Could not encode the snapshot")
    return buf.tobytes(), result
