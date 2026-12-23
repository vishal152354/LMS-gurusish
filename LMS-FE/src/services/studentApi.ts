import { http } from './http'
import type { AnswerInput, CertificateBatch, VoiceResult, SongDetails, SongResult, AnswerResponse, FinalResult, FlashcardDeck, JoinResponse, SaveAnswerInput, SaveAnswerResponse, StartTestResponse, StoredResult, StudentTest, PracticeQuestion, PrepBook, PrepMaterial, QuestionLogEntry } from '@/types/api'

/** One Music Gym practice session reported by the Gurusish Music Platform. */
export interface GymActivity {
  id: string
  kind: 'voice' | 'studio'
  at: string
  title: string
  raga: string
  bpm: number | null
  duration_sec: number
  score: number | null
  notes: number | null
  detail: Record<string, unknown>
}

export interface GymSummary {
  sessions: number
  minutes: number
  voice_sessions: number
  studio_sessions: number
  average_score: number | null
  last_at: string | null
}

export const studentApi = {
  /** The student's Music Gym token: the music platform uses it to report practice here. */
  gymLink: (roll_number: string) =>
    http.post<{ token: string }>('/student/gym/link', { roll_number }).then((r) => r.data.token),
  gymActivity: (roll_number: string) =>
    http.get<{ activities: GymActivity[]; summary: GymSummary }>('/student/gym/activity', { params: { roll_number, t: Date.now() } }).then((r) => r.data),

  join: (roll_number: string, name: string) =>
    http.post<JoinResponse>('/student/join', { roll_number, name }).then((r) => r.data),

  certificate: (event_id: string, roll_number: string) =>
    http.get<CertificateBatch>(`/student/certificate/${encodeURIComponent(event_id)}`, { params: { roll_number } }).then((r) => r.data),
  /** A one-time link token for a voice assessment on the Gurusish Music Platform. */
  voiceStart: (event_id: string, roll_number: string) =>
    http.post<{ token: string; expires_in_hours: number }>('/student/voice/start', { event_id, roll_number }).then((r) => r.data),
  voiceResult: (event_id: string, roll_number: string) =>
    http.get<VoiceResult>(`/student/voice/result/${encodeURIComponent(event_id)}`, { params: { roll_number } }).then((r) => r.data),
  songResult: (event_id: string, roll_number: string) =>
    http.get<SongResult>(`/student/song/result/${encodeURIComponent(event_id)}`, { params: { roll_number } }).then((r) => r.data),
  /** Send a song recording; it is scored right away. One recording per test. */
  songSubmit: (r: { event_id: string; roll_number: string; durationS: number; faceChecks: number; faceOkChecks: number; audio: Blob; face: Blob | null; video: Blob | null }) => {
    const fd = new FormData()
    fd.append('event_id', r.event_id)
    fd.append('roll_number', r.roll_number)
    fd.append('duration_s', String(r.durationS))
    fd.append('face_checks', String(r.faceChecks))
    fd.append('face_ok_checks', String(r.faceOkChecks))
    fd.append('audio', r.audio, 'audio.wav')
    if (r.face) fd.append('face', r.face, 'face.jpg')
    if (r.video) fd.append('video', r.video, r.video.type.includes('mp4') ? 'video.mp4' : 'video.webm')
    return http.post<{ score: number; max_marks: number; grade: string; song: SongDetails }>('/student/song/submit', fd, { timeout: 300_000 }).then((x) => x.data)
  },
  myTests: (roll_number: string) =>
    http.get<{ tests: StudentTest[] }>('/student/my-tests', { params: { roll_number, t: Date.now() } }).then((r) => r.data.tests),

  startTest: (student_id: string, upload_id: string, event_id: string) =>
    http.post<StartTestResponse>('/student/viva/start', { student_id, upload_id, event_id }, { timeout: 90_000 }).then((r) => r.data),

  answer: (session_id: string, input: AnswerInput) =>
    http.post<AnswerResponse>(`/student/viva/answer/${session_id}`, input).then((r) => r.data),

  /** Save (or clear) one question's answer and/or its mark-for-review flag. */
  saveAnswer: (session_id: string, input: SaveAnswerInput) =>
    http.post<SaveAnswerResponse>(`/student/viva/save/${session_id}`, input).then((r) => r.data),

  /** Submit the whole test; unanswered questions score 0. */
  finishTest: (session_id: string) =>
    http.post<FinalResult>(`/student/viva/finish/${session_id}`, {}).then((r) => r.data),

  flashcards: (event_id: string, student_id: string) =>
    http.get<FlashcardDeck>(`/student/viva/flashcards/${encodeURIComponent(event_id)}`, { params: { student_id, t: Date.now() } }).then((r) => r.data),

  // Preparation: the course book's lessons, open to every student without a test being set
  prepLibrary: (student_id: string) =>
    http.get<{ books: PrepBook[] }>('/student/prep/library', { params: { student_id, t: Date.now() } }).then((r) => r.data.books),
  prepMaterial: (student_id: string, module_ids: string[]) =>
    http.post<{ modules: PrepMaterial[] }>('/student/prep/material', { student_id, module_ids }).then((r) => r.data.modules),
  practice: (student_id: string, module_ids: string[], count: number) =>
    http.post<{ questions: PracticeQuestion[] }>('/student/prep/practice', { student_id, module_ids, count }).then((r) => r.data.questions),
  practiceCheck: (student_id: string, q: PracticeQuestion, answer: AnswerInput) =>
    http.post<QuestionLogEntry>('/student/prep/practice/check', { student_id, module_id: q.module_id, question_id: q.id, right_order: q.right_order, ...answer }).then((r) => r.data),
  practiceFinish: (student_id: string, scores: { module_id: string; correct: number; total: number }[]) =>
    http.post('/student/prep/practice/finish', { student_id, scores }).then((r) => r.data),

  logIntegrity: (session_id: string, event_type: string) =>
    http.post<{ warning_count: number; flagged: boolean }>(`/student/viva/integrity/${session_id}`, {
      event_type, timestamp: new Date().toISOString(),
    }).then((r) => r.data),

  result: (student_id: string, upload_id: string, event_id?: string) =>
    http.get<StoredResult>(`/student/result/${encodeURIComponent(student_id)}/${encodeURIComponent(upload_id)}`, {
      params: event_id ? { event_id } : undefined,
    }).then((r) => r.data),
}
