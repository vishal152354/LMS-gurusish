import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import { LegacyTeacherRedirect, RequireAdmin, RequireProfessor, RequireStudent } from './guards'
import { FullPageSpinner } from '@/components/FullPageSpinner'
import { RouteError } from '@/components/RouteError'
import LoginPage from '@/features/auth/LoginPage'
import StudentLayout from '@/features/student/StudentLayout'
import ProfessorLayout from '@/features/professor/ProfessorLayout'

// Heavier screens load on demand
const TestsPage = lazy(() => import('@/features/student/TestsPage'))
const PreparationPage = lazy(() => import('@/features/student/PreparationPage'))
const TakeTestPage = lazy(() => import('@/features/student/TakeTestPage'))
const StudentCertificatePage = lazy(() => import('@/features/student/CertificatePage'))
const VoiceResultPage = lazy(() => import('@/features/student/VoiceResultPage'))
const SongTestPage = lazy(() => import('@/features/student/SongTestPage'))
const SongResultPage = lazy(() => import('@/features/student/SongResultPage'))
const ResultPage = lazy(() => import('@/features/student/ResultPage'))
const GymActivityPage = lazy(() => import('@/features/student/GymActivityPage'))
const ContentPage = lazy(() => import('@/features/professor/ContentPage'))
const EventsPage = lazy(() => import('@/features/professor/EventsPage'))
const QuestionEditorPage = lazy(() => import('@/features/professor/QuestionEditorPage'))
const CertificatesPage = lazy(() => import('@/features/professor/CertificatesPage'))
const RosterPage = lazy(() => import('@/features/professor/RosterPage'))
const ResultsPage = lazy(() => import('@/features/professor/ResultsPage'))
const LivePage = lazy(() => import('@/features/professor/LivePage'))
const TeacherGymPage = lazy(() => import('@/features/professor/GymPage'))
const AdminLayout = lazy(() => import('@/features/admin/AdminLayout'))
const SchoolsPage = lazy(() => import('@/features/admin/SchoolsPage'))
const GroupsPage = lazy(() => import('@/features/admin/GroupsPage'))
const AdminsPage = lazy(() => import('@/features/admin/AdminsPage'))
const AdminHome = lazy(() => import('@/features/admin/AdminHome'))
const TeachersPage = lazy(() => import('@/features/admin/TeachersPage'))
const StudentsPage = lazy(() => import('@/features/admin/StudentsPage'))
const AdminContentPage = lazy(() => import('@/features/admin/ContentPage'))
const ResultsListPage = lazy(() => import('@/features/admin/ResultsListPage'))
const TestResultsPage = lazy(() => import('@/features/admin/TestResultsPage'))
const MusicRecorderPage = lazy(() => import('@/features/recorder/MusicRecorderPage'))

const s = (el: ReactNode) => <Suspense fallback={<FullPageSpinner />}>{el}</Suspense>

export const router = createBrowserRouter([
  { path: '/', element: <LoginPage />, errorElement: <RouteError /> },
  // Standalone song assessment — no sign-in
  { path: '/recorder', element: s(<MusicRecorderPage />), errorElement: <RouteError /> },
  {
    element: <RequireStudent />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/student',
        element: <StudentLayout />,
        children: [
          { index: true, element: s(<TestsPage />) },
          { path: 'test/:eventId', element: s(<TakeTestPage />) },
          { path: 'result/:eventId', element: s(<ResultPage />) },
          { path: 'voice-result/:eventId', element: s(<VoiceResultPage />) },
          { path: 'song-result/:eventId', element: s(<SongResultPage />) },
          { path: 'prep', element: s(<PreparationPage />) },
          { path: 'gym', element: s(<GymActivityPage />) },
        ],
      },
      // the music recorder has its own full page
      { path: '/student/song/:eventId', element: s(<SongTestPage />) },
      // full-page, printable (no dashboard chrome)
      { path: '/student/certificate/:eventId', element: s(<StudentCertificatePage />) },
    ],
  },
  {
    element: <RequireProfessor />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/teacher',
        element: <ProfessorLayout />,
        children: [
          { index: true, element: <Navigate to="content" replace /> },
          { path: 'content', element: s(<ContentPage />) },
          { path: 'events', element: s(<EventsPage />) },
          { path: 'events/:eventId/questions', element: s(<QuestionEditorPage />) },
          { path: 'roster', element: s(<RosterPage />) },
          { path: 'results', element: s(<ResultsPage />) },
          { path: 'live', element: s(<LivePage />) },
          { path: 'gym', element: s(<TeacherGymPage />) },
        ],
      },
      // full-page, printable (no dashboard chrome)
      { path: '/teacher/certificates/:eventId', element: s(<CertificatesPage />) },
    ],
  },
  {
    element: <RequireAdmin />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/admin',
        element: s(<AdminLayout />),
        children: [
          { index: true, element: s(<AdminHome />) },
          { path: 'schools', element: s(<SchoolsPage />) },
          { path: 'groups', element: s(<GroupsPage />) },
          { path: 'admins', element: s(<AdminsPage />) },
          { path: 'content', element: s(<AdminContentPage />) },
          { path: 'teachers', element: s(<TeachersPage />) },
          { path: 'students', element: s(<StudentsPage />) },
          { path: 'results', element: s(<ResultsListPage />) },
          { path: 'results/:eventId', element: s(<TestResultsPage />) },
        ],
      },
    ],
  },
  // old links from before the rename
  { path: '/professor/*', element: <LegacyTeacherRedirect /> },
  { path: '*', element: <RouteError notFound /> },
], { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' })
