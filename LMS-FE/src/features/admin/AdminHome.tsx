import { Navigate } from 'react-router'
import { useAdminScope } from './scope'

/** /admin → super and group admins start on Schools, a school admin on their content library. */
export default function AdminHome() {
  const { multi } = useAdminScope()
  return <Navigate to={multi ? 'schools' : 'content'} replace />
}
