import type { AnswerInput } from '@/types/api'

/** Has the student given any answer (an option, some text, or at least one match line)? */
export const hasAnswer = (a?: AnswerInput | null) =>
  !!a && (!!a.answer_text?.trim() || !!a.match?.some((p) => p !== null && p !== undefined))

/** "B" → 1; anything else → null */
export const letterIndex = (letter?: string | null) => {
  const c = (letter ?? '').trim().toUpperCase()
  return c.length === 1 && c >= 'A' && c <= 'H' ? c.charCodeAt(0) - 65 : null
}
