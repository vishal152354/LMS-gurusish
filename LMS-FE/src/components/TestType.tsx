import { BookOpen, Disc3, Mic, Music } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { TestMode, VoiceSettings } from '@/types/api'

export interface TypedTest { mode?: TestMode; voice?: VoiceSettings | null }

/** "SARALI VARISAI - 1" → "Sarali Varisai 1" */
const lessonName = (name: string) =>
  name.toLowerCase().replace(' - ', ' ').replace(/(^|[\s(])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())

/** What kind of test it is, in the same words everywhere. The server's test_type_name() writes the same for Excel. */
export function testTypeName({ mode, voice }: TypedTest) {
  if (mode === 'song') return 'Song recording'
  if (mode !== 'voice') return 'Theory'
  return `Voice assessment · ${voice?.app === 'varisai' ? lessonName(voice.lesson_name ?? 'Varisai Studio') : 'Swarasthana Exercise'}`
}

export function TestTypeBadge({ test, className }: { test: TypedTest; className?: string }) {
  const Icon = test.mode === 'song' ? Disc3 : test.mode !== 'voice' ? BookOpen : test.voice?.app === 'varisai' ? Music : Mic
  return <Badge variant={test.mode === 'voice' || test.mode === 'song' ? 'accent' : 'default'} className={className}><Icon className="size-3 shrink-0" />{testTypeName(test)}</Badge>
}
