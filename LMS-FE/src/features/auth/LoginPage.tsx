import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { BarChart3, BookOpenCheck, Hand, Mic, ShieldCheck } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Carousel, CarouselContent, CarouselDots, CarouselItem } from '@/components/ui/carousel'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTour } from '@/features/guide/guideContext'
import { apiError } from '@/services/http'
import { authApi } from '@/services/authApi'
import { useAppDispatch, useAppSelector } from '@/store'
import { adminLoggedIn, professorLoggedIn, studentLoggedIn } from '@/store/authSlice'

const signInSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or roll number').max(64),
  secret: z.string().min(1, 'Enter your password'),
})

const SLIDES = [
  { icon: BookOpenCheck, title: 'From course notes to question paper', body: 'Upload a PDF or Word file — Pariksha builds a knowledge graph and writes a fresh MCQ paper for every test.' },
  { icon: Hand, title: 'Answer by drag and drop', body: 'Students drag the right option into place on any device, and see why it’s right straight after.' },
  { icon: BarChart3, title: 'Results that explain themselves', body: 'Per-student answer charts, question-by-question breakdowns and one-click Excel export.' },
  { icon: ShieldCheck, title: 'Fair by design', body: 'One attempt per test, full-screen mode and tab-switch monitoring keep every test honest.' },
]

export default function LoginPage() {
  const [params, setParams] = useSearchParams()
  // Two tabs only. Old ?role=teacher/admin/group/super links land on the shared sign-in.
  const tab = params.get('role') === 'recorder' ? 'recorder' : 'pariksha'
  const { student, professor, admin } = useAppSelector((s) => s.auth)
  const loc = useLocation()
  const from = (loc.state as { from?: string })?.from
  const signedIn = tab === 'pariksha' && (admin || professor || student)
  useTour('login', !signedIn)

  // Already signed in → go straight in
  if (tab === 'pariksha' && admin) return <Navigate to={from?.startsWith('/admin') ? from : '/admin'} replace />
  if (tab === 'pariksha' && professor) return <Navigate to={from?.startsWith('/teacher') ? from : '/teacher'} replace />
  if (tab === 'pariksha' && student) return <Navigate to="/student" replace />

  return (
    <div className="flex min-h-screen flex-col">
      <header className="brand-bar shadow-[0_6px_20px_rgb(90_79_192/0.25)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 lg:px-8">
          <Brand subtitle="AI viva & assessment portal" />
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-4 py-10 lg:grid-cols-[1.1fr_1fr] lg:px-8">
        <section className="hidden lg:block">
          <p className="text-sm font-bold uppercase tracking-[0.12em] text-accent">Learning, made joyful</p>
          <h1 className="mt-4 font-display text-5xl font-bold leading-[1.1]">
            Assess understanding,<br /><span className="text-primary">not memory.</span>
          </h1>
          <Carousel className="mt-12 max-w-md">
            <CarouselContent>
              {SLIDES.map(({ icon: Icon, title, body }) => (
                <CarouselItem key={title}>
                  <div className="pr-6">
                    <Icon className="size-6 text-accent" aria-hidden="true" />
                    <h2 className="mt-3 text-lg font-semibold">{title}</h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                  </div>
                </CarouselItem>
              ))}
            </CarouselContent>
            <CarouselDots className="mt-6 justify-start" />
          </Carousel>
        </section>

        <section className="mx-auto w-full max-w-md animate-fade-up">
          <Card className="shadow-[0_20px_50px_rgb(108_93_211/0.15)]">
            <CardContent className="p-6 sm:p-8">
              <h2 className="text-center font-display text-2xl font-bold">Welcome!</h2>
              <p className="mt-1 text-center text-sm text-muted-foreground">Choose how you’re using Pariksha today.</p>
              <Tabs value={tab} onValueChange={(v) => setParams(v === 'recorder' ? { role: v } : {}, { replace: true })} className="mt-6">
                <TabsList className="grid h-auto w-full grid-cols-2 gap-1" data-tour="login-role">
                  <TabsTrigger value="pariksha" className="px-2"><BookOpenCheck />Pariksha</TabsTrigger>
                  <TabsTrigger value="recorder" className="px-2"><Mic />Music recorder</TabsTrigger>
                </TabsList>
                <div data-tour="login-form">
                  <TabsContent value="pariksha"><SignInForm /></TabsContent>
                  <TabsContent value="recorder"><RecorderForm /></TabsContent>
                </div>
              </Tabs>
            </CardContent>
          </Card>
          <p className="mt-6 text-center text-xs text-subtle-foreground">Data stays on your institution’s server.</p>
        </section>
      </div>
    </div>
  )
}

/** One form for every account. The backend recognises staff usernames and roll numbers. */
function SignInForm() {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const loc = useLocation()
  const from = (loc.state as { from?: string })?.from
  const form = useForm<z.infer<typeof signInSchema>>({ resolver: zodResolver(signInSchema), defaultValues: { identifier: '', secret: '' } })

  useEffect(() => { form.setFocus('identifier') }, [form])

  async function onSubmit(v: z.infer<typeof signInSchema>) {
    try {
      const res = await authApi.signIn(v.identifier.trim(), v.secret)
      if (res.kind === 'admin') {
        dispatch(adminLoggedIn({ token: res.token, id: res.admin_id, displayName: res.display_name,
          role: res.role, schoolId: res.school_id, schoolName: res.school_name,
          groupId: res.group_id ?? null, groupName: res.group_name ?? '', viewSchool: null }))
        navigate(from?.startsWith('/admin') ? from : '/admin')
      } else if (res.kind === 'teacher') {
        dispatch(professorLoggedIn({ token: res.token, id: res.professor_id, displayName: res.display_name, schoolName: res.school_name }))
        navigate(from?.startsWith('/teacher') ? from : '/teacher')
      } else {
        dispatch(studentLoggedIn({ id: res.student_id, roll: res.roll, name: res.name }))
        toast.success(`Welcome${res.is_returning ? ' back' : ''}, ${res.name.split(' ')[0]}!`)
        navigate('/student')
      }
    } catch (e) {
      form.setError('secret', { message: apiError(e, 'Invalid username or password') })
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        <FormField control={form.control} name="identifier" render={({ field }) => (
          <FormItem>
            <FormLabel>Username or roll number</FormLabel>
            <FormControl><Input autoComplete="username" autoCapitalize="none" spellCheck={false} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={form.control} name="secret" render={({ field }) => (
          <FormItem>
            <FormLabel>Password</FormLabel>
            <FormControl><Input type="password" autoComplete="current-password" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <Button type="submit" size="lg" className="mt-2" loading={form.formState.isSubmitting}>Sign in</Button>
        <p className="text-center text-xs text-muted-foreground">
          Signing in with a roll number? Your full name is your password.
        </p>
      </form>
    </Form>
  )
}

const recorderSchema = z.object({
  name: z.string().trim().min(2, 'Enter the singer’s full name').max(80),
  roll: z.string().trim().max(32, 'That roll number is too long'),
  song: z.string().trim().max(120, 'That song name is too long'),
})

/** Standalone song assessment: no account needed, opens the recorder page. */
function RecorderForm() {
  const navigate = useNavigate()
  const form = useForm<z.infer<typeof recorderSchema>>({ resolver: zodResolver(recorderSchema), defaultValues: { name: '', roll: '', song: '' } })

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((v) => navigate('/recorder', { state: v }))} className="flex flex-col gap-4" noValidate>
        <FormField control={form.control} name="name" render={({ field }) => (
          <FormItem>
            <FormLabel>Singer’s name</FormLabel>
            <FormControl><Input autoComplete="name" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="roll" render={({ field }) => (
            <FormItem>
              <FormLabel>Roll number <span className="font-normal text-subtle-foreground">(optional)</span></FormLabel>
              <FormControl><Input autoCapitalize="characters" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="song" render={({ field }) => (
            <FormItem>
              <FormLabel>Song <span className="font-normal text-subtle-foreground">(optional)</span></FormLabel>
              <FormControl><Input {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <Button type="submit" size="lg" className="mt-2"><Mic />Open music recorder</Button>
        <p className="text-center text-xs text-muted-foreground">
          Song assessment — records your singing while checking your face is fully in view. No account needed.
        </p>
      </form>
    </Form>
  )
}

