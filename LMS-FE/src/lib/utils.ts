import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
}

export function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

import moment from 'moment'
/** The backend stores naive UTC ISO strings (no "Z"); read them as UTC. */
export const fromUtc = (iso: string) => moment.utc(iso).local()

/** 45 → "45 seconds", 60 → "1 minute", 90 → "1 min 30 s". */
export function durationText(seconds: number) {
  const m = Math.floor(seconds / 60), s = seconds % 60
  return !m ? `${s} seconds` : s ? `${m} min ${s} s` : `${m} minute${m === 1 ? '' : 's'}`
}
