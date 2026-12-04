import { useParams } from 'react-router'
import { CertificatePrintPage } from '@/components/certificates/CertificatePrintPage'
import { studentApi } from '@/services/studentApi'
import { useAppSelector } from '@/store'

/** A student's own course-completion certificate for one test. */
export default function CertificatePage() {
  const { eventId = '' } = useParams()
  const student = useAppSelector((s) => s.auth.student)!
  return (
    <CertificatePrintPage load={() => studentApi.certificate(eventId, student.roll)} single
      backTo="/student" backLabel="My tests" />
  )
}
