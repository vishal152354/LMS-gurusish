import { useAppSelector } from '@/store'

/** Which school the admin console is showing.
 *  - school admin: always their own school
 *  - super admin:  the school picked in the header (null = every school) */
export function useAdminScope() {
  const admin = useAppSelector((s) => s.auth.admin)!
  const isSuper = admin.role === 'super'
  const schoolId = isSuper ? admin.viewSchool ?? null : admin.schoolId ?? null
  return {
    isSuper,
    schoolId,
    /** super admin looking at every school: lists show which school each row belongs to */
    allSchools: isSuper && !schoolId,
    token: admin.token,
  }
}
