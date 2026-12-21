import { useEffect, useState } from 'react'
import { env } from '@/lib/env'
import { studentApi } from '@/services/studentApi'

const tokens = new Map<string, Promise<string>>()

/** The student's Music Gym token, fetched once per roll number. */
function gymToken(roll: string) {
  let p = tokens.get(roll)
  if (!p) {
    p = studentApi.gymLink(roll)
    p.catch(() => tokens.delete(roll))
    tokens.set(roll, p)
  }
  return p
}

/**
 * A Music Gym address on the Gurusish Music Platform for this student. Once the gym token
 * arrives, the address carries it, so the practice done there shows up in Gym activity.
 * Until then (or if Pariksha can't be reached) it is the plain address.
 */
export function useMusicGymUrl(roll: string, path = '') {
  const plain = `${env.musicPlatformUrl}${path}`
  const [token, setToken] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    gymToken(roll).then((t) => live && setToken(t), () => {})
    return () => { live = false }
  }, [roll])
  if (!token) return plain
  const api = env.apiBaseUrl || window.location.origin   // dev: the Vite proxy serves the API
  return `${plain}${path.includes('?') ? '&' : '?'}gym=${encodeURIComponent(token)}&api=${encodeURIComponent(api)}`
}
