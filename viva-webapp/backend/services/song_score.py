"""Automatic score (0-100) for a sung recording: how well the steady notes are in tune.

There is no reference tune for a free choice of song, so this measures tuning only:
1. Track the singer's pitch through the recording (autocorrelation, every 20 ms).
2. Pick out the steady notes; slides and gamakas between notes are left out.
3. Work out the singer's own pitch standard (they needn't be on A=440), then measure how far
   each steady note is from the nearest semitone. Longer notes count for more.

It cannot tell whether the right song was sung, or judge words, rhythm or expression, so the
teacher can listen to the recording and change the score.
"""
import io
import wave

RATE = 11025
HOP = 220                    # 20 ms
WIN = 1024                   # 93 ms: two periods of the lowest note
F_MIN, F_MAX = 75.0, 900.0
FULL_MARKS_CENTS = 5.0       # this close to the note scores 100
NO_MARKS_CENTS = 35.0        # this far away scores 0
MIN_VOICED_S = 5.0
MIN_NOTES = 6
MIN_DIFFERENT_NOTES = 3


class NotEnoughSinging(ValueError):
    pass


def _samples(wav: bytes):
    import numpy as np
    try:
        with wave.open(io.BytesIO(wav)) as w:
            channels, width, rate, frames = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
            raw = w.readframes(frames)
    except (wave.Error, EOFError) as e:
        raise ValueError("The recording must be a WAV file") from e
    if width != 2 or not channels or rate < 8000:
        raise ValueError("The recording must be a 16-bit WAV file")
    x = np.frombuffer(raw[:len(raw) // (2 * channels) * 2 * channels], dtype="<i2").astype(np.float32) / 32768
    if channels > 1:
        x = x.reshape(-1, channels).mean(axis=1)
    if rate != RATE and len(x):
        # smooth over one output sample first, so high sounds don't fold down into the singing range
        k = max(1, round(rate / RATE))
        if k > 1:
            c = np.concatenate([[0.0], np.cumsum(x, dtype=np.float64)])
            x = ((c[k:] - c[:-k]) / k).astype(np.float32)
        x = np.interp(np.arange(0, len(x), rate / RATE), np.arange(len(x)), x).astype(np.float32)
    return x


def _pitch_track(x):
    """Pitch in cents (NaN where nobody is singing), one value per 20 ms."""
    import numpy as np
    if len(x) < WIN:
        return np.array([])
    n = 1 + (len(x) - WIN) // HOP
    out = np.full(n, np.nan)
    window = np.hanning(WIN).astype(np.float32)
    size = 2 * WIN
    win_ac = np.fft.irfft(np.abs(np.fft.rfft(window, size)) ** 2)[:WIN]
    lo, hi = int(RATE / F_MAX), int(RATE / F_MIN) + 1
    rms = np.array([np.sqrt(np.mean(x[i * HOP:i * HOP + WIN] ** 2)) for i in range(n)])
    gate = max(0.004, 0.12 * float(np.percentile(rms, 95)))
    for start in range(0, n, 2000):                       # in blocks, to keep memory small
        idx = np.arange(start, min(n, start + 2000))
        idx = idx[rms[idx] > gate]
        if not len(idx):
            continue
        frames = np.stack([x[i * HOP:i * HOP + WIN] for i in idx])
        frames = (frames - frames.mean(axis=1, keepdims=True)) * window
        ac = np.fft.irfft(np.abs(np.fft.rfft(frames, size, axis=1)) ** 2, axis=1)[:, :hi + 2]
        ac = ac / (ac[:, :1] + 1e-12) / (win_ac[:hi + 2] / win_ac[0])
        for row, i in zip(ac, idx):
            seg = row[lo:hi]
            peaks = np.flatnonzero((seg[1:-1] > seg[:-2]) & (seg[1:-1] >= seg[2:])) + 1
            if not len(peaks):
                continue
            best = seg[peaks].max()
            if best < 0.6:
                continue
            p = lo + int(peaks[np.flatnonzero(seg[peaks] >= 0.9 * best)[0]])    # first strong peak: avoids octave-down slips
            a, b, c = row[p - 1], row[p], row[p + 1]
            d = a - 2 * b + c
            lag = p + (0.5 * (a - c) / d if d else 0.0)
            out[i] = 1200 * np.log2(RATE / lag / 440.0)
    return out


def _steady_notes(cents):
    """[(median cents, frames)] for every stretch of 160 ms or more held on one pitch."""
    import numpy as np
    notes, run = [], []

    def close():
        if len(run) >= 8:
            core = run[1:-1]
            notes.append((float(np.median(core)), len(run)))
        run.clear()

    for c in cents:
        if np.isnan(c):
            close()
        elif run and (abs(c - run[-1]) > 30 or abs(c - float(np.median(run))) > 45):
            close()
            run.append(c)
        else:
            run.append(c)
    close()
    return notes


def score(wav: bytes) -> dict:
    import numpy as np
    cents = _pitch_track(_samples(wav))
    voiced_s = float(np.count_nonzero(~np.isnan(cents))) * HOP / RATE if len(cents) else 0.0
    notes = _steady_notes(cents) if len(cents) else []
    if voiced_s < MIN_VOICED_S or len(notes) < MIN_NOTES:
        raise NotEnoughSinging("We couldn't hear enough singing to score. Sing closer to the microphone, "
                               "for at least 15 seconds, then try again.")
    pitch = np.array([p for p, _ in notes])
    weight = np.array([n for _, n in notes], dtype=float)
    # the singer's own standard: the average position within a semitone, going round the circle
    offset = float(np.angle(np.sum(weight * np.exp(2j * np.pi * pitch / 100)))) * 100 / (2 * np.pi)
    away = (pitch - offset + 50) % 100 - 50
    if len(set(np.round((pitch - offset) / 100).astype(int))) < MIN_DIFFERENT_NOTES:
        raise NotEnoughSinging("We only heard one or two different notes. Sing the song, then try again.")
    marks = np.clip((NO_MARKS_CENTS - np.abs(away)) / (NO_MARKS_CENTS - FULL_MARKS_CENTS), 0, 1) * 100
    return {
        "score": round(float(np.average(marks, weights=weight)), 1),
        "notes": len(notes),
        "in_tune_percent": round(100 * float(weight[np.abs(away) <= 15].sum() / weight.sum())),
        "average_cents_off": round(float(np.average(np.abs(away), weights=weight)), 1),
        "singing_seconds": round(voiced_s, 1),
    }
