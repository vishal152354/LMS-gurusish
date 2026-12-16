import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

export interface StudentSession { id: string; roll: string; name: string }
export interface ProfessorSession { token: string; id: string; displayName: string; avatar?: string | null; schoolName?: string }
export interface AdminSession {
  token: string; id: string; displayName: string
  role?: 'super' | 'group' | 'school'   // missing on sessions saved before schools existed (refreshed from /me)
  schoolId?: string | null
  schoolName?: string
  groupId?: string | null            // group admin: the school group they manage
  groupName?: string
  viewSchool?: string | null         // super and group admins: the school picked in the header filter (null = all)
}

interface AuthState {
  student: StudentSession | null
  professor: ProfessorSession | null
  admin?: AdminSession | null
}

const initialState: AuthState = { student: null, professor: null, admin: null }

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    studentLoggedIn: (s, a: PayloadAction<StudentSession>) => { s.student = a.payload },
    studentLoggedOut: (s) => { s.student = null },
    professorLoggedIn: (s, a: PayloadAction<ProfessorSession>) => { s.professor = { ...a.payload, avatar: s.professor?.avatar ?? null } },
    professorLoggedOut: (s) => { s.professor = null },
    professorAvatarSet: (s, a: PayloadAction<string | null>) => { if (s.professor) s.professor.avatar = a.payload },
    adminLoggedIn: (s, a: PayloadAction<AdminSession>) => { s.admin = a.payload },
    adminLoggedOut: (s) => { s.admin = null },
    adminProfileUpdated: (s, a: PayloadAction<Pick<AdminSession, 'displayName' | 'role' | 'schoolId' | 'schoolName' | 'groupId' | 'groupName'>>) => {
      if (s.admin) Object.assign(s.admin, a.payload)
    },
    adminViewSchoolSet: (s, a: PayloadAction<string | null>) => { if (s.admin) s.admin.viewSchool = a.payload },
  },
})

export const {
  studentLoggedIn, studentLoggedOut, professorLoggedIn, professorLoggedOut, professorAvatarSet, adminLoggedIn, adminLoggedOut,
  adminProfileUpdated, adminViewSchoolSet,
} = authSlice.actions
export default authSlice.reducer
