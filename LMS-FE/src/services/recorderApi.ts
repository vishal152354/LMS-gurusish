import { http } from './http'

export interface FaceBox { x: number; y: number; w: number; h: number; status: string; ok: boolean }
export interface FaceCheck { width: number; height: number; faces: FaceBox[]; status: string; ok: boolean }
export interface SavedRecording {
  id: string
  name: string
  roll: string
  song: string
  recorded_at: string
  duration_s: number
  face_checks: number
  face_ok_checks: number
  face_ok_percent: number | null
  snapshot_status: string
  snapshot_ok: boolean
}
export interface RecordingUpload {
  name: string
  roll: string
  song: string
  durationS: number
  faceChecks: number
  faceOkChecks: number
  audio: Blob
  face: Blob
}

/** Standalone music recorder — no sign-in. */
export const recorderApi = {
  check: (frame: Blob, signal?: AbortSignal) => {
    const fd = new FormData()
    fd.append('frame', frame, 'frame.jpg')
    return http.post<FaceCheck>('/recorder/check', fd, { signal, timeout: 10_000 }).then((r) => r.data)
  },
  save: (r: RecordingUpload) => {
    const fd = new FormData()
    fd.append('name', r.name)
    fd.append('roll', r.roll)
    fd.append('song', r.song)
    fd.append('duration_s', String(r.durationS))
    fd.append('face_checks', String(r.faceChecks))
    fd.append('face_ok_checks', String(r.faceOkChecks))
    fd.append('audio', r.audio, 'audio.wav')
    fd.append('face', r.face, 'face.jpg')
    return http.post<SavedRecording>('/recorder/sessions', fd, { timeout: 180_000 }).then((r) => r.data)
  },
}
