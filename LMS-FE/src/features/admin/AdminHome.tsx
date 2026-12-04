import { Navigate } from 'react-router'
import { useAdminScope } from './scope'

/** /admin → the super admin starts on Schools, a school admin on their content library. */
export default function AdminHome() {
  const { isSuper } = useAdminScope()
  return <Navigate to={isSuper ? 'schools' : 'content'} replace />
}
