import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Dumbbell, LogOut } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { NotificationBell } from '@/components/NotificationBell'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useNotificationSocket } from '@/hooks/useNotificationSocket'
import { cn, initials } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store'
import { studentLoggedOut } from '@/store/authSlice'
import { useMusicGymUrl } from './musicGym'

export default function StudentLayout() {
  const student = useAppSelector((s) => s.auth.student)!
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const inTest = useLocation().pathname.includes('/test/')
  const gymUrl = useMusicGymUrl(student.roll)
  useNotificationSocket({ role: 'student', id: student.roll })

  return (
    <div className="min-h-screen">
      {!inTest && (
        <header className="sticky top-0 z-30 brand-bar shadow-[0_6px_20px_rgb(90_79_192/0.25)]">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
            <Link to="/student" aria-label="My tests"><Brand /></Link>
            <div className="flex items-center gap-2">
              <Button asChild variant="ghost" size="sm">
                <a href={gymUrl} target="_blank" rel="noopener"><Dumbbell /><span className="hidden sm:inline">Music Gym</span></a>
              </Button>
              <NotificationBell />
              <div className="hidden items-center gap-2.5 sm:flex">
                <Avatar><AvatarFallback>{initials(student.name)}</AvatarFallback></Avatar>
                <div className="leading-tight">
                  <div className="text-sm font-semibold">{student.name}</div>
                  <div className="text-xs text-muted-foreground tabular">{student.roll}</div>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => { dispatch(studentLoggedOut()); navigate('/') }}>
                <LogOut />Sign out
              </Button>
            </div>
          </div>
        </header>
      )}
      {!inTest && (
        <nav className="border-b border-border bg-card/60 backdrop-blur" aria-label="Student">
          <div className="mx-auto flex max-w-5xl gap-1 px-4">
            {[['/student', 'My tests'], ['/student/prep', 'Preparation'], ['/student/gym', 'Gym activity']].map(([to, label]) => (
              <NavLink key={to} to={to} end
                className={({ isActive }) => cn('-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive ? 'border-accent text-accent' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                {label}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
      <Outlet />
    </div>
  )
}
