import { useParams, useSearchParams } from 'react-router'
import { CertificatePrintPage } from '@/components/certificates/CertificatePrintPage'
import { professorApi } from '@/services/professorApi'

/** A teacher's certificates for one test; ?roll=… shows a single student's. */
export default function CertificatesPage() {
  const { eventId = '' } = useParams()
  const [params] = useSearchParams()
  const roll = params.get('roll') ?? undefined
  return (
    <CertificatePrintPage load={() => professorApi.certificates(eventId, roll)} single={!!roll}
      backTo={`/teacher/results?event=${eventId}`} backLabel="Results" />
  )
}
