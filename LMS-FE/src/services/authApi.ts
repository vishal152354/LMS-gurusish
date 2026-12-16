import { http } from './http'
import type { AdminLogin, JoinResponse, ProfessorLogin } from '@/types/api'

/** One sign-in for every account; the backend works out which kind it is. */
export type SignInResult =
  | ({ kind: 'admin' } & AdminLogin)
  | ({ kind: 'teacher' } & ProfessorLogin)
  | ({ kind: 'student'; roll: string } & JoinResponse)

export const authApi = {
  signIn: (identifier: string, secret: string) =>
    http.post<SignInResult>('/auth/login', { identifier, secret }).then((r) => r.data),
}
