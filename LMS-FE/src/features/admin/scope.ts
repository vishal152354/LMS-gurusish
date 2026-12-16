import { useAppSelector } from '@/store'

/** Which school the admin console is showing.
 *  - school admin: always their own school
 *  - group admin:  the branch picked in the header (null = every branch in their group)
 *  - super admin:  the school picked in the header (null = every school) */
export function useAdminScope() {
  const admin = useAppSelector((s) => s.auth.admin)!
  const isSuper = admin.role === 'super'
  const isGroup = admin.role === 'group'
  const multi = isSuper || isGroup
  const schoolId = multi ? admin.viewSchool ?? null : admin.schoolId ?? null
  return {
    isSuper,
    isGroup,
    /** super or group admin: sees more than one school */
    multi,
    schoolId,
    /** looking at more than one school: lists show which school each row belongs to */
    allSchools: multi && !schoolId,
    /** how to say "all of them" in page text */
    every: isGroup ? 'every branch in your group' : 'every school',
    token: admin.token,
  }
}
