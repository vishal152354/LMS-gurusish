import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router'
import { FullPageSpinner } from '@/components/FullPageSpinner'
import MusicRecorderPage from '@/features/recorder/MusicRecorderPage'
import { apiError } from '@/services/http'
import { studentApi } from '@/services/studentApi'
import { useAppSelector } from '@/store'
import type { StudentTest } from '@/types/api'

/** A song recording test: the music recorder, tied to one student and one test. */
export default function SongTestPage() {
  const { eventId = '' } = useParams()
  const student = useAppSelector((s) => s.auth.student)!
  const [test, setTest] = useState<StudentTest | null | undefined>(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    studentApi.myTests(student.roll)
      .then((ts) => setTest(ts.find((t) => t.event_id === eventId && t.mode === 'song') ?? null))
      .catch((e) => setError(apiError(e)))
  }, [eventId, student.roll])

  if (error) return <p className="p-10 text-center text-sm text-destructive-text">{error}</p>
  if (test === undefined) return <FullPageSpinner />
  if (test === null) return <Navigate to="/student" replace />
  if (test.attempted) return <Navigate to={`/student/song-result/${eventId}`} replace />
  return (
    <MusicRecorderPage assignment={{
      eventId, title: test.title, name: student.name, roll: student.roll,
      song: test.song?.song ?? '', instructions: test.song?.instructions ?? '',
      durationS: test.song?.duration_s ?? null, video: test.song?.video ?? null,
    }} />
  )
}
