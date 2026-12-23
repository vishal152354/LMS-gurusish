import { http } from './http'
import type { GymActivity, GymSummary } from './studentApi'
import type {
  CertificateBatch, CertificateSettings, VoiceOptions, ContentItem, CreateEventInput, CreateEventResponse, EditableQuestion, EventDetail, EventQuestions, EventResults, EventSummary, ModuleBank,
  GenerationProgress, OrchestratorStatus, ProfessorLogin, RosterUploadResponse,
} from '@/types/api'

/** A student on the teacher's rosters, with their Music Gym totals. */
export interface TeacherGymStudent {
  roll_number: string
  name: string
  sessions: number
  sessions_this_week: number
  voice_sessions: number
  minutes: number
  average_score: number | null
  last_at: string | null
}

export interface TeacherGym {
  students: TeacherGymStudent[]
  summary: { students: number; practising_this_week: number; sessions: number; minutes: number; average_score: number | null }
}

export const professorApi = {
  // Music Gym practice by the students on this teacher's rosters
  gym: () => http.get<TeacherGym>('/professor/gym', { params: { t: Date.now() } }).then((r) => r.data),
  gymStudent: (roll: string) =>
    http.get<{ activities: GymActivity[]; summary: GymSummary }>(`/professor/gym/${encodeURIComponent(roll)}`).then((r) => r.data),

  login: (username: string, password: string) =>
    http.post<ProfessorLogin>('/professor/login', { username, password }).then((r) => r.data),
  me: () => http.get<{ professor_id: string; username: string; display_name: string; school_name?: string;
    certificates?: CertificateSettings }>('/professor/me').then((r) => r.data),
  certificates: (event_id: string, roll?: string) =>
    http.get<CertificateBatch>(`/professor/events/${event_id}/certificates`, roll ? { params: { roll } } : undefined).then((r) => r.data),

  // content library (read-only; the admin uploads)
  listContent: () => http.get<ContentItem[]>('/professor/content').then((r) => r.data),
  /** Which lessons students can study in Preparation. */
  setModules: (upload_id: string, available: Record<string, boolean>) =>
    http.put(`/professor/content/${encodeURIComponent(upload_id)}/modules`, { available }).then((r) => r.data),
  moduleBank: (module_id: string, retry = false) =>
    http.get<ModuleBank>(`/professor/modules/${module_id}/bank`, { params: { retry } }).then((r) => r.data),

  // events
  listEvents: () => http.get<EventSummary[]>('/professor/events').then((r) => r.data),
  getEvent: (event_id: string) => http.get<EventDetail>(`/professor/events/${event_id}`).then((r) => r.data),
  createEvent: (input: CreateEventInput) =>
    // Question generation runs inside this request and can take minutes on free models
    http.post<CreateEventResponse>('/professor/events', input, { timeout: 0 }).then((r) => r.data),
  generationProgress: (progress_id: string) =>
    http.get<GenerationProgress>(`/professor/events/progress/${encodeURIComponent(progress_id)}`).then((r) => r.data),
  voiceOptions: () => http.get<VoiceOptions>('/professor/voice-options').then((r) => r.data),
  questions: (event_id: string) => http.get<EventQuestions>(`/professor/events/${event_id}/questions`).then((r) => r.data),
  saveQuestions: (event_id: string, questions: EditableQuestion[]) =>
    http.put<{ ok: boolean; num_questions: number; total_marks: number; attempts_started: number }>(
      `/professor/events/${event_id}/questions`, { questions }).then((r) => r.data),
  deleteEvent: (event_id: string) => http.delete(`/professor/events/${event_id}`).then((r) => r.data),

  // roster + results
  uploadRoster: (event_id: string, file: File, token: string) => {
    const fd = new FormData()
    fd.append('token', token)
    fd.append('file', file)
    return http.post<RosterUploadResponse>(`/professor/events/${event_id}/roster`, fd).then((r) => r.data)
  },
  results: (event_id: string) => http.get<EventResults>(`/professor/events/${event_id}/results`).then((r) => r.data),
  /** A student's song recording ('audio') or the snapshot taken at its end ('face'). */
  songFileUrl: (event_id: string, roll: string, part: 'audio' | 'face' | 'video', token: string) =>
    `${http.defaults.baseURL ?? ''}/professor/events/${event_id}/song/${encodeURIComponent(roll)}/${part}?token=${encodeURIComponent(token)}`,
  /** What a student submitted for a voice assessment. */
  voiceFileUrl: (event_id: string, roll: string, part: 'audio' | 'video', token: string) =>
    `${http.defaults.baseURL ?? ''}/professor/events/${event_id}/voice/${encodeURIComponent(roll)}/${part}?token=${encodeURIComponent(token)}`,
  songScore: (event_id: string, roll: string, score: number, comment: string) =>
    http.put<{ score: number; grade: string }>(`/professor/events/${event_id}/song/${encodeURIComponent(roll)}/score`, { score, comment }).then((r) => r.data),
  exportUrl: (event_id: string, token: string) =>
    `${http.defaults.baseURL ?? ''}/professor/events/${event_id}/export?token=${encodeURIComponent(token)}`,

  // live
  liveStatus: () => http.get<OrchestratorStatus>('/orchestrator/status').then((r) => r.data),
}
