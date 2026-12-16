import { http } from './http'
import type {
  AdminLogin, AdminProfile, AdminStats, AdminTest, ContentItem, EventResults, ManagedStudent, NewAccount, PipelineStatus,
  School, SchoolAdmin, SchoolGroup, Teacher,
} from '@/types/api'

/** Super and group admins can narrow any list to one school; school admins are always limited to theirs (server-side). */
const inSchool = (schoolId?: string | null) => (schoolId ? { params: { school_id: schoolId } } : undefined)

export const adminApi = {
  login: (username: string, password: string) =>
    http.post<AdminLogin>('/admin/login', { username, password }).then((r) => r.data),
  me: () => http.get<AdminProfile>('/admin/me').then((r) => r.data),
  stats: (schoolId?: string | null) => http.get<AdminStats>('/admin/stats', inSchool(schoolId)).then((r) => r.data),

  // schools (super admin; a group admin manages the branches in their group)
  listSchools: () => http.get<School[]>('/admin/schools').then((r) => r.data),
  createSchool: (body: { name: string; code?: string; city?: string; group_id?: string | null }) =>
    http.post<{ id: string; name: string; code: string }>('/admin/schools', body).then((r) => r.data),
  updateSchool: (id: string, body: { name: string; city?: string; group_id?: string | null }) =>
    http.patch(`/admin/schools/${encodeURIComponent(id)}`, body).then((r) => r.data),
  setCertificates: (id: string, enabled: boolean, min_pct: number) =>
    http.put(`/admin/schools/${encodeURIComponent(id)}/certificates`, { enabled, min_pct }).then((r) => r.data),
  deleteSchool: (id: string) => http.delete(`/admin/schools/${encodeURIComponent(id)}`).then((r) => r.data),

  // school groups (super admin; a group admin sees their own)
  listGroups: () => http.get<SchoolGroup[]>('/admin/groups').then((r) => r.data),
  createGroup: (body: { name: string; code?: string; school_ids: string[] }) =>
    http.post<{ id: string; name: string; code: string }>('/admin/groups', body).then((r) => r.data),
  updateGroup: (id: string, body: { name: string; school_ids: string[] }) =>
    http.patch(`/admin/groups/${encodeURIComponent(id)}`, body).then((r) => r.data),
  deleteGroup: (id: string) => http.delete(`/admin/groups/${encodeURIComponent(id)}`).then((r) => r.data),

  // admins
  listAdmins: (schoolId?: string | null) => http.get<SchoolAdmin[]>('/admin/admins', inSchool(schoolId)).then((r) => r.data),
  createAdmin: (body: NewAccount) => http.post<{ id: string }>('/admin/admins', body).then((r) => r.data),
  resetAdminPassword: (id: string, password: string) =>
    http.post(`/admin/admins/${encodeURIComponent(id)}/password`, { password }).then((r) => r.data),
  deleteAdmin: (id: string) => http.delete(`/admin/admins/${encodeURIComponent(id)}`).then((r) => r.data),

  // content library (teachers of the same school build tests from it)
  listContent: (schoolId?: string | null) => http.get<ContentItem[]>('/admin/content', inSchool(schoolId)).then((r) => r.data),
  uploadContent: (file: File, token: string, onProgress?: (pct: number) => void, schoolId?: string | null) => {
    const fd = new FormData()
    fd.append('token', token)
    fd.append('file', file)
    if (schoolId) fd.append('school_id', schoolId)
    return http.post<{ upload_id: string; filename: string }>('/admin/content/upload', fd, {
      timeout: 0,
      onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
    }).then((r) => r.data)
  },
  pipelineStatus: (upload_id: string) =>
    http.get<PipelineStatus>(`/student/pipeline/status/${encodeURIComponent(upload_id)}`).then((r) => r.data),
  renameContent: (upload_id: string, display_name: string) =>
    http.patch(`/admin/content/${encodeURIComponent(upload_id)}`, { display_name }).then((r) => r.data),
  retryContent: (upload_id: string) => http.post(`/admin/content/${encodeURIComponent(upload_id)}/retry`).then((r) => r.data),
  deleteContent: (upload_id: string) => http.delete(`/admin/content/${encodeURIComponent(upload_id)}`).then((r) => r.data),

  // teachers
  listTeachers: (schoolId?: string | null) => http.get<Teacher[]>('/admin/teachers', inSchool(schoolId)).then((r) => r.data),
  createTeacher: (body: NewAccount) => http.post<{ id: string }>('/admin/teachers', body).then((r) => r.data),
  resetTeacherPassword: (id: string, password: string) =>
    http.post(`/admin/teachers/${encodeURIComponent(id)}/password`, { password }).then((r) => r.data),
  deleteTeacher: (id: string) => http.delete(`/admin/teachers/${encodeURIComponent(id)}`).then((r) => r.data),

  // students
  listStudents: (schoolId?: string | null) => http.get<ManagedStudent[]>('/admin/students', inSchool(schoolId)).then((r) => r.data),
  deleteStudent: (id: string) => http.delete(`/admin/students/${encodeURIComponent(id)}`).then((r) => r.data),

  // test results (every teacher's tests in scope)
  listTests: (schoolId?: string | null) => http.get<AdminTest[]>('/admin/tests', inSchool(schoolId)).then((r) => r.data),
  testResults: (event_id: string) =>
    http.get<EventResults>(`/admin/tests/${encodeURIComponent(event_id)}/results`).then((r) => r.data),
  exportUrl: (event_id: string, token: string) =>
    `${http.defaults.baseURL ?? ''}/admin/tests/${encodeURIComponent(event_id)}/export?token=${encodeURIComponent(token)}`,
}
