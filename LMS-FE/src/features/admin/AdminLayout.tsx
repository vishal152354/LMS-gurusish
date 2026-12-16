import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import {
  BarChart3, BookOpenCheck, Building2, FileText, GraduationCap, LogOut, Network, Presentation, ShieldCheck, Users,
} from 'lucide-react'
import { Brand } from '@/components/Brand'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { adminApi } from '@/services/adminApi'
import { useAppDispatch, useAppSelector } from '@/store'
import { adminLoggedOut, adminProfileUpdated, adminViewSchoolSet } from '@/store/authSlice'
import type { AdminStats, School } from '@/types/api'
import { ADMIN_CHANGED } from './adminEvents'
import { useAdminScope } from './scope'

const ALL = '__all__'

export default function AdminLayout() {
  const admin = useAppSelector((s) => s.auth.admin)!
  const { isSuper, isGroup, multi, schoolId } = useAdminScope()
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [schools, setSchools] = useState<School[]>([])

  // Sessions saved before schools existed have no role yet; refresh the profile on entry
  useEffect(() => {
    adminApi.me().then((p) => dispatch(adminProfileUpdated({
      displayName: p.display_name, role: p.role, schoolId: p.school_id, schoolName: p.school_name,
      groupId: p.group_id ?? null, groupName: p.group_name ?? '',
    }))).catch(() => {})
  }, [dispatch])

  useEffect(() => {
    if (!multi) return
    const load = () => adminApi.listSchools().then(setSchools).catch(() => {})
    load()
    window.addEventListener(ADMIN_CHANGED, load)
    return () => window.removeEventListener(ADMIN_CHANGED, load)
  }, [multi])

  // Counts refresh whenever a page changes something (it dispatches this event) or the school in view changes
  useEffect(() => {
    setStats(null)
    const load = () => adminApi.stats(schoolId).then(setStats).catch(() => {})
    load()
    window.addEventListener(ADMIN_CHANGED, load)
    return () => window.removeEventListener(ADMIN_CHANGED, load)
  }, [schoolId])

  const logout = () => {
    dispatch(adminLoggedOut())
    navigate('/')
  }

  const nav = [
    ...(isSuper ? [{ to: 'groups', label: 'Groups', icon: Network }] : []),
    ...(multi ? [{ to: 'schools', label: isGroup ? 'Branches' : 'Schools', icon: Building2 }] : []),
    { to: 'content', label: 'Content', icon: FileText },
    { to: 'admins', label: 'Admins', icon: ShieldCheck },
    { to: 'teachers', label: 'Teachers', icon: Presentation },
    { to: 'students', label: 'Students', icon: GraduationCap },
    { to: 'results', label: 'Test results', icon: BarChart3 },
  ]
  const viewing = schools.find((s) => s.id === schoolId)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 brand-bar shadow-[0_6px_20px_rgb(90_79_192/0.25)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 lg:px-6">
          <Brand subtitle={isSuper ? 'Super admin console' : isGroup ? admin.groupName || 'Group admin console' : admin.schoolName || 'Admin console'} />
          <div className="flex items-center gap-2">
            <span className="hidden text-right sm:block">
              <span className="block text-sm font-semibold leading-tight">{admin.displayName}</span>
              <span className="block text-xs leading-tight opacity-80">{isSuper ? 'Super admin · all schools' : isGroup ? (schools.length ? `Group admin · ${schools.length} branches` : 'Group admin') : 'School admin'}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={logout}><LogOut />Sign out</Button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 lg:px-6" aria-label="Admin sections">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to}
              className={({ isActive }) => cn(
                'flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap',
                isActive ? 'bg-card-strong text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}>
              <Icon className="size-4" />{label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 lg:px-6">
        {multi && (
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-muted-foreground">Viewing</span>
            <Select value={schoolId ?? ALL} onValueChange={(v) => dispatch(adminViewSchoolSet(v === ALL ? null : v))}>
              <SelectTrigger className="w-72" aria-label="School in view"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{isGroup ? 'All branches' : 'All schools'}{schools.length ? ` (${schools.length})` : ''}</SelectItem>
                {schools.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ''}</SelectItem>)}
              </SelectContent>
            </Select>
            {viewing && <Badge variant="accent">{viewing.code}</Badge>}
            {schoolId && <Button variant="ghost" size="sm" onClick={() => dispatch(adminViewSchoolSet(null))}>{isGroup ? 'Show all branches' : 'Show all schools'}</Button>}
          </div>
        )}
        {/* 6 counts fit on one row; with schools (and groups) they go in rows of four so labels stay readable */}
        <div className={cn('mb-8 grid grid-cols-2 gap-3', stats?.schools !== undefined ? 'sm:grid-cols-4' : 'sm:grid-cols-3 lg:grid-cols-6')}>
          {stats?.groups !== undefined && <Stat label="Groups" value={stats.groups} icon={Network} />}
          {stats?.schools !== undefined && <Stat label={isGroup ? 'Branches' : 'Schools'} value={stats.schools} icon={Building2} />}
          <Stat label="Admins" value={stats?.admins} icon={ShieldCheck} />
          <Stat label="Teachers" value={stats?.teachers} icon={Presentation} />
          <Stat label="Students" value={stats?.students} icon={Users} />
          <Stat label="Content" value={stats?.content} icon={FileText} />
          <Stat label="Tests" value={stats?.tests} icon={BookOpenCheck} />
          <Stat label="Attempts" value={stats?.attempts} icon={GraduationCap} />
        </div>
        <Outlet />
      </main>
    </div>
  )
}

function Stat({ label, value, icon: Icon }: { label: string; value?: number; icon: typeof Users }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon className="size-5" /></span>
        <div className="min-w-0">
          {value === undefined ? <Skeleton className="h-7 w-10" /> : <div className="text-2xl font-bold tabular">{value}</div>}
          <div className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
        </div>
      </CardContent>
    </Card>
  )
}
