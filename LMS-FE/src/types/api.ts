// Shapes returned by the Pariksha FastAPI backend (viva-webapp/backend).

// ── Student ────────────────────────────────────────────────
export interface JoinResponse {
  student_id: string
  name: string
  is_returning: boolean
}

/** unguided = "Exam": answers only at the end. guided = "Preparation": flashcards first, answer after every question. */
/** voice: singing on the Gurusish Music Platform. song: recorded in the music recorder. Both are scored out of 100. */
export type TestMode = 'guided' | 'unguided' | 'voice' | 'song'

/** A study card shown before a guided test. */
export interface TestFlashcard {
  id: string
  topic: string
  question: string
  answer: string
  tip: string
  source: string
}

export interface FlashcardDeck {
  status: 'ready' | 'generating' | 'failed'
  cards: TestFlashcard[]
}

export interface StudentTest {
  event_id: string
  title: string
  mode?: TestMode
  upload_id: string
  filename: string
  ready: boolean
  num_questions: number
  max_marks: number
  attempted: boolean
  score: number | null
  grade: string | null
  certificate?: boolean      // a course-completion certificate is available to download
  voice?: VoiceSettings | null   // voice assessment: the teacher's settings
  song?: SongSettings | null     // song recording: what to sing
}

export interface Flashcard {
  question: string
  correct_letter: string
  correct_option: string
  explanation: string
  was_correct: boolean
}

export type QuestionType = 'mcq' | 'fill_blank' | 'match'

/** A question as the student sees it during the test — never includes the answer. */
export type QuestionView =
  | { type: 'mcq'; question: string; options: string[] }
  | { type: 'fill_blank'; question: string }
  | { type: 'match'; question: string; left: string[]; right: string[] }

export interface MatchPair { left: string; chosen: string | null; correct: string; ok: boolean }

/** One answered question, released only once the whole test is submitted. */
export interface QuestionLogEntry {
  question_number: number
  type?: QuestionType           // absent on older (MCQ-only) attempts
  question: string
  options?: string[]
  selected_index?: number | null
  correct_index?: number
  correct_option: string
  student_answer?: string | null
  correct_answer?: string
  pairs?: MatchPair[]
  is_correct: boolean
  explanation: string
  marks_awarded: number
  max_marks?: number
}

export interface StartTestResponse {
  session_id: string
  greeting_text: string
  first_question_text: string
  options: string[]
  question: QuestionView
  question_number: number
  total_questions: number
  marks_per_question: number
  total_marks: number
  mode?: TestMode
  current_node: string
  /** the whole paper (newer backends): lets the student move between questions freely */
  questions?: QuestionView[]
}
/** POST /student/viva/save/{session_id}: question numbers (1-based) answered and marked for review */
export interface SaveAnswerResponse {
  ok: boolean
  answered: number[]
  marked: number[]
  review?: QuestionLogEntry          // guided: the answer just marked
}

export interface FinalResult {
  final_marks: number
  max_marks: number
  percent: number
  grade: string
  feedback: string
  strong_areas: string[]
  areas_to_improve: string[]
  closing_text: string
  viva_complete: true
  correct_count: number
  total_questions: number
  marks_per_question: number
  student_name: string
  filename: string
  upload_id: string
  question_log: QuestionLogEntry[]
  review?: QuestionLogEntry     // guided tests: the last answer, marked
}

/** Before the last question: just the next question — no correctness, no score. */
export interface AnswerNext {
  accepted: true
  viva_complete: false
  question: QuestionView
  question_number: number
  total_questions: number
  answered: number
  review?: QuestionLogEntry     // guided tests: the answer just given, marked
}

export type AnswerResponse = AnswerNext | FinalResult

export interface AnswerInput { answer_text?: string; match?: (number | null)[] }
export interface SaveAnswerInput extends AnswerInput { question_number: number; marked?: boolean }
/** GET /student/result/{student_id}/{upload_id} */
export interface StoredResult {
  student_name: string
  roll_number: string
  filename: string
  date: string
  final_marks: number
  grade: string
  strong_areas: string[]
  areas_to_improve: string[]
  overall_comment: string
  question_log?: QuestionLogEntry[]
  max_marks?: number
  total_questions?: number
}

// ── Professor ──────────────────────────────────────────────
export interface ProfessorLogin {
  token: string
  professor_id: string
  display_name: string
  school_id?: string | null
  school_name?: string
  certificates?: CertificateSettings
}

export interface ContentItem {
  upload_id: string
  filename: string
  display_name: string
  okf_ready: boolean
  uploaded_at: string
  step: number
  percentage: number
  label: string
  failed?: boolean         // last processing attempt failed or was interrupted
  school_id?: string | null
  school_name?: string
  test_count?: number      // tests that use this content
  modules?: ContentModule[]
}

/** How far the flashcards and questions of a module are. */
export interface BankSummary {
  status: 'ready' | 'pending' | 'generating' | 'failed'
  counts: { flashcards: number; qa: number; questions: number }
}

/** A chapter of the course book, in its own order and wording. */
export interface ContentModule extends BankSummary {
  id: string
  label: string            // "Lesson 1"
  title: string
  page_from: number | null
  page_to: number | null
  available: boolean       // students can study it in Preparation
}

export interface BankCard { id: string; topic: string; question: string; answer: string }
export interface BankItems<Q> { flashcards: (BankCard & { tip: string })[]; qa: BankCard[]; questions: Q[] }
export interface ModuleBank extends BankItems<Omit<EditableQuestion, 'marks'> & { id: string }> { id: string; name: string; status: BankSummary['status'] }

export interface PrepModule extends ContentModule { practice: { last: number; best: number; times: number } | null }
export interface PrepBook { upload_id: string; title: string; modules: PrepModule[] }
export interface PrepMaterial extends BankItems<unknown> { id: string; name: string; book: string; status: BankSummary['status'] }
export type PracticeQuestion = QuestionView & { id: string; module_id: string; module: string; right_order: number[] | null }

export interface PipelineStatus {
  step: number
  step_name: string
  percentage: number
  okf_ready: boolean
  message: string
}

export interface EventSummary {
  mode?: TestMode
  voice?: VoiceSettings | null
  song?: SongSettings | null
  event_id: string
  title: string
  upload_id: string
  content_name: string
  upload_ids?: string[]
  event_date: string
  status: string
  max_students: number
  num_questions: number
  question_types?: Record<QuestionType, number>
  marks_per_question: number
  type_marks?: Record<QuestionType, number>
  total_marks?: number
  roster_count: number
  completed: number
  created_at: string
}

// The full question paper as the teacher edits it (answers included)
export interface EditableQuestion {
  type: QuestionType
  question: string
  marks: number
  explanation?: string
  options?: string[]          // mcq
  correct_index?: number      // mcq
  answer?: string             // fill_blank (the question holds one "____")
  alternatives?: string[]     // fill_blank
  left?: string[]             // match: right[i] matches left[i]
  right?: string[]
}

export interface EventQuestions {
  event_id: string
  title: string
  mode: TestMode
  questions: EditableQuestion[]
  attempts_started: number
  attempts_completed: number
}

export interface RosterEntry {
  id: string
  event_id: string
  roll_number: string
  name: string | null
  email: string | null
  added_at: string
}

export interface EventDetail {
  event_id: string
  title: string
  event_date: string
  status: string
  upload_id: string
  roster: RosterEntry[]
}

export interface CreateEventInput {
  voice?: VoiceSettingsInput | VarisaiSettingsInput
  song?: SongSettings
  upload_ids?: string[]
  module_ids?: string[]    // lessons to use, for items where not all are
  mode: TestMode
  title: string
  question_types?: Record<QuestionType, number>
  marks_per_question?: number
  type_marks?: Record<QuestionType, number>
  event_date?: string
  progress_id?: string
}

export interface CreateEventResponse {
  event_id: string
  num_questions: number
  question_types: Record<QuestionType, number>
  requested: Record<QuestionType, number>
  marks_per_question: number
  type_marks?: Record<QuestionType, number>
  total_marks: number
  reused_from_earlier?: number
}

export type GenerationStage = 'pending' | 'reading' | 'generating' | 'checking' | 'saving' | 'done' | 'failed'
export interface GenerationProgress {
  stage: GenerationStage
  attempt: number
  done?: number      // batches finished
  total?: number     // batches in this paper
  generated?: number
}

export interface RosterUploadResponse {
  added: number
  notified: number
  skipped?: number
  warning?: string
}

// ── Voice assessments (sung on the Gurusish Music Platform) ──
/** Where a voice assessment is sung. */
export type VoiceApp = 'swarasthana' | 'varisai'
/** A setting the teacher can lock or leave to the student. */
export type VoiceSettingKey = 'raga' | 'principal_index' | 'key' | 'bpm' | 'program' | 'strictness' | 'drone'
export interface VoiceSettings {
  app?: VoiceApp                           // missing on older tests: swarasthana
  raga: string; raga_name: string
  principal_index?: number; middle_note?: string        // swarasthana only, like program
  key: string; pitch: number
  bpm: number
  program?: string; program_name?: string
  lesson?: string; lesson_name?: string                 // varisai only, down to `times`
  speed?: string; speed_name?: string
  guru_mode?: string; guru_mode_name?: string
  times?: number
  strictness: 'gentle' | 'standard' | 'strict'; strictness_name: string
  drone: boolean
  feedback: boolean
  student_can_change?: VoiceSettingKey[]   // missing on older tests: everything is locked
  student_changed?: VoiceSettingKey[]      // on a result: what the student chose themselves
  duration_s?: number                      // recording length the teacher set (missing on older tests)
  length_s?: number                        // the real length: a challenge routine has its own
  video?: boolean                          // camera required, or not used
}
export interface VoiceSettingsInput {
  raga: string; principal_index: number; key: string; bpm: number; program: string
  strictness: VoiceSettings['strictness']; drone: boolean
  student_can_change: VoiceSettingKey[]
  duration_s: number
  video: boolean
}
/** Varisai Studio: the lesson, tempo, speed, style and repeats set the length, so students can't change them. */
export interface VarisaiSettingsInput {
  app: 'varisai'
  lesson: string; raga: string; key: string; bpm: number
  speed: string; guru_mode: string; rep_unit: string; times: number
  strictness: VoiceSettings['strictness']; drone: boolean
  student_can_change: VoiceSettingKey[]
  video: boolean
}
type Option = { value: string; label: string }
export interface VarisaiOptions {
  categories: { name: string; lessons: { value: string; label: string; raga: string | null; beats: number }[] }[]
  ragas: Option[]; speeds: Option[]; modes: Option[]; units: Option[]
  max_seconds: number; max_rate: number; max_times: number
}
export interface VoiceOptions {
  varisai: VarisaiOptions
  ragas: { value: string; label: string; default_middle: number; middle_notes: { value: number; label: string }[] }[]
  keys: { value: string; label: string }[]
  programs: { value: string; label: string; seconds: number | null }[]
  strictness: { value: VoiceSettings['strictness']; label: string }[]
}
/** How one swara went (from the music platform's per-note scoring). */
export interface SwaraStat { name: string; octave: number; n: number; score: number; offset: number | null; inTune: number }
/** What was sung, stored with a voice assessment attempt. */
export interface VoiceDetails {
  score: number
  notes: number
  raga?: string | null
  middle_note?: string | null
  bpm?: number | null
  duration_sec?: number | null
  completed_routine?: boolean | null
  settings?: VoiceSettings | null
  audio?: boolean                 // the student's voice was submitted with the score
  video?: boolean
  takes?: number | null           // how many times they started recording
  swara_stats?: SwaraStat[]
}
export interface VoiceResult {
  event_id: string
  title: string
  teacher_name: string
  score: number
  max_marks: number
  grade: string
  completed_at: string | null
  settings: VoiceSettings | null
  voice: VoiceDetails
  certificate: boolean
}

// ── Song recordings (sung on camera in the music recorder) ──
/** Length and camera are null on tests made before teachers set them. */
export interface SongSettings { song: string; instructions: string; duration_s: number | null; video: boolean | null }
export interface SongDetails {
  song: string
  score: number
  auto_score: number
  duration_sec: number
  face_ok_percent: number | null
  snapshot_ok: boolean | null
  video?: boolean
  face?: boolean                  // missing on older recordings, which all have a snapshot
  notes: number
  in_tune_percent: number
  average_cents_off: number
  singing_seconds: number
  teacher_marked: boolean
  comment: string
}
export interface SongResult {
  event_id: string
  title: string
  teacher_name: string
  score: number
  max_marks: number
  grade: string
  completed_at: string | null
  song: SongDetails
  certificate: boolean
}

export interface AnswerBreakdown {
  correct: number
  wrong: number
  unanswered: number
  questions: {
    number: number; type?: QuestionType; question: string; chosen: string | null; correct_option: string
    is_correct: boolean; marks_awarded?: number; max_marks?: number; pairs?: MatchPair[] | null
    voice?: VoiceDetails | null
    song?: SongDetails | null
  }[] | null
}

export type ResultStatus = 'Completed' | 'In Progress' | 'Pending' | 'No Show' | 'Not Booked' | 'Not Attempted'
export interface ResultRow {
  roll_number: string
  student_name: string
  topic: string
  status: ResultStatus
  total: number | string
  max_marks: number
  grade: string
  breakdown: AnswerBreakdown | null
}

export interface EventResults {
  event_id: string
  title: string
  results: ResultRow[]
}

export interface LiveSession {
  session_id: string
  roll_number: string
  student_name: string
  event_id: string
  upload_id: string
  started_at: string
  question_number: number
  score_so_far: number
  status: string
}

export interface OrchestratorStatus {
  active_count: number
  reserved_count: number
  slots_used: number
  available_slots: number
  active_sessions: LiveSession[]
  queue: { roll_number: string; student_name: string; position: number }[]
  queue_length: number
}

// ── Admin ─────────────────────────────────────────────────
export type AdminRole = 'super' | 'group' | 'school'
export interface AdminProfile {
  admin_id: string
  username?: string
  display_name: string
  role: AdminRole
  school_id: string | null
  school_name: string
  group_id?: string | null
  group_name?: string
}
export interface AdminLogin extends AdminProfile { token: string }
export interface AdminStats {
  teachers: number; students: number; tests: number; attempts: number; content?: number
  admins?: number; schools?: number      // schools: super and group admins, all-schools view only
  groups?: number                       // super admin, all-schools view only
}
export interface CertificateSettings { enabled: boolean; min_pct: number }
export interface Certificate {
  roll_number: string
  name: string
  marks: number
  max_marks: number
  percentage: number
  grade: string | null
  completed_at: string | null
  certificate_id: string
}
export interface CertificateBatch {
  event_id: string
  test_title: string
  course: string
  test_date: string
  teacher_name: string
  school_name: string
  school_city: string
  school_code: string
  min_pct: number
  below_minimum: number
  certificates: Certificate[]
}
export interface School {
  id: string
  name: string
  code: string
  city: string
  created_at: string
  certificates_enabled: boolean
  certificate_min_pct: number
  group_id: string | null
  group_name: string
  admins: number
  teachers: number
  students: number
  content: number
  tests: number
  attempts: number
  average_pct: number | null
}
export interface SchoolAdmin {
  id: string
  username: string
  display_name: string
  role: AdminRole
  school_id: string | null
  school_name: string
  group_id: string | null
  group_name: string
  created_at: string
  is_you: boolean
}
export interface NewAccount {
  username: string; password: string; display_name: string; school_id?: string | null
  role?: 'school' | 'group'; group_id?: string | null      // admins only; 'group' is super admin only
}
/** A school group: branches of one school (e.g. all Sunrise Public Schools) run by a group admin. */
export interface SchoolGroup {
  id: string
  name: string
  code: string
  created_at: string
  schools: { id: string; name: string; code: string; city: string }[]
  admins: { id: string; username: string; display_name: string }[]
  teachers: number
  students: number
  tests: number
  attempts: number
  average_pct: number | null
}
export interface Teacher {
  id: string
  username: string
  display_name: string
  created_at: string
  test_count: number
  school_id?: string | null
  school_name?: string
}
export interface ManagedStudent {
  id: string; roll_number: string; name: string; created_at: string; tests_taken: number
  school_id?: string | null; school_name?: string
}
export interface AdminTest {
  voice?: VoiceSettings | null
  school_id?: string | null
  school_name?: string
  mode?: TestMode
  event_id: string
  title: string
  event_date: string
  created_at: string
  teacher_name: string
  teacher_username: string | null
  content_name: string
  num_questions: number
  question_types: Record<QuestionType, number>
  type_marks: Record<QuestionType, number>
  total_marks: number
  roster_count: number
  completed: number
  average_pct: number | null
}
