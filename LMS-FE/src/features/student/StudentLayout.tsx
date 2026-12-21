import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { Dumbbell, LogOut } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { NotificationBell } from '@/components/NotificationBell'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useNotificationSocket } from '@/hooks/useNotificationSocket'
import { env } from '@/lib/env'
import { initials } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store'
import { studentLoggedOut } from '@/store/authSlice'

export default function StudentLayout() {
  const student = useAppSelector((s) => s.auth.student)!
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const inTest = useLocation().pathname.includes('/test/')
  useNotificationSocket({ role: 'student', id: student.roll })

  return (
    <div className="min-h-screen">
      {!inTest && (
        <header className="sticky top-0 z-30 brand-bar shadow-[0_6px_20px_rgb(90_79_192/0.25)]">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
            <Link to="/student" aria-label="My tests"><Brand /></Link>
            <div className="flex items-center gap-2">
              <Button asChild variant="ghost" size="sm">
                <a href={env.musicPlatformUrl} target="_blank" rel="noopener"><Dumbbell /><span className="hidden sm:inline">Music Gym</span></a>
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
      <Outlet />
    </div>
  )
}
