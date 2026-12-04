import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowRight, Award, Building2, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { adminApi } from '@/services/adminApi'
import { apiError } from '@/services/http'
import { useAppDispatch } from '@/store'
import { adminViewSchoolSet } from '@/store/authSlice'
import type { School } from '@/types/api'
import { adminChanged } from './adminEvents'

const tone = (pct: number | null) =>
  pct === null ? 'text-muted-foreground' : pct >= 60 ? 'text-success-text' : pct >= 40 ? 'text-warning-text' : 'text-destructive-text'

export default function SchoolsPage() {
  const [schools, setSchools] = useState<School[] | null>(null)
  const [editing, setEditing] = useState<School | 'new' | null>(null)
  const [toDelete, setToDelete] = useState<School | null>(null)
  const [certFor, setCertFor] = useState<School | null>(null)
  const dispatch = useAppDispatch()
  const navigate = useNavigate()

  const load = useCallback(async () => {
    try { setSchools(await adminApi.listSchools()) } catch (e) { toast.error(apiError(e)); setSchools([]) }
  }, [])
  useEffect(() => { load() }, [load])

  const open = (s: School, to = 'teachers') => { dispatch(adminViewSchoolSet(s.id)); navigate(`/admin/${to}`) }

  async function remove(s: School) {
    try {
      await adminApi.deleteSchool(s.id)
      setSchools((xs) => xs?.filter((x) => x.id !== s.id) ?? null)
      adminChanged()
      toast.success(`${s.name} deleted`)
    } catch (e) { toast.error('Could not delete the school', { description: apiError(e) }) }
  }

  const occupied = (s: School) => s.admins + s.teachers + s.students + s.content > 0

  return (
    <div className="animate-fade-up">
      <PageHeader title="Schools"
        description="Every school on the portal. Open a school to see and manage its admins, teachers, students, content and results; its school admins see only that school."
        actions={<Button onClick={() => setEditing('new')}><Plus />Add school</Button>} />

      <div className="grid gap-4 md:grid-cols-2">
        {!schools && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-52 rounded-xl" />)}
        {schools?.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground md:col-span-2">No schools yet.</p>}
        {schools?.map((s) => (
          <Card key={s.id} className="transition-colors hover:border-border-strong">
            <CardContent className="flex flex-col gap-4 p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"><Building2 className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-lg font-semibold">{s.name}</h3>
                    <Badge variant="accent">{s.code}</Badge>
                  </div>
                  {s.city && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="size-3.5" />{s.city}</p>}
                </div>
                <div className="flex">
                  <Button size="icon" variant="ghost" className="size-8" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`} title="Edit"><Pencil /></Button>
                  <Button size="icon" variant="ghost" className="size-8 hover:text-destructive-text" onClick={() => setToDelete(s)}
                    aria-label={`Delete ${s.name}`} title="Delete"><Trash2 /></Button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {([['Admins', s.admins, 'admins'], ['Teachers', s.teachers, 'teachers'], ['Students', s.students, 'students'],
                   ['Content', s.content, 'content'], ['Tests', s.tests, 'results'], ['Attempts', s.attempts, 'results']] as const).map(([label, n, to]) => (
                  <button key={label} type="button" onClick={() => open(s, to)}
                    className="rounded-lg border border-border bg-muted/50 px-2 py-2 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft">
                    <div className="text-lg font-bold tabular">{n}</div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
                  </button>
                ))}
              </div>

              <button type="button" onClick={() => setCertFor(s)}
                className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm transition-colors hover:border-accent/40 hover:bg-accent-soft">
                <Award className={cn('size-4 shrink-0', s.certificates_enabled ? 'text-accent' : 'text-muted-foreground')} />
                <span className="flex-1">
                  Certificates{' '}
                  {s.certificates_enabled
                    ? <span className="text-muted-foreground">— teachers can issue them{s.certificate_min_pct > 0 ? ` (score ${s.certificate_min_pct}%+)` : ''}</span>
                    : <span className="text-muted-foreground">— off</span>}
                </span>
                <Badge variant={s.certificates_enabled ? 'success' : 'default'}>{s.certificates_enabled ? 'On' : 'Off'}</Badge>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  Average score{' '}
                  <span className={cn('font-semibold tabular', tone(s.average_pct))}>{s.average_pct === null ? '—' : `${s.average_pct}%`}</span>
                </p>
                <Button size="sm" variant="outline" onClick={() => open(s)}>Open school<ArrowRight /></Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <CertificateDialog school={certFor} onClose={() => setCertFor(null)} onSaved={load} />
      <SchoolDialog school={editing} onClose={() => setEditing(null)} onSaved={() => { load(); adminChanged() }} />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete {toDelete?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {toDelete && occupied(toDelete)
              ? 'This school still has admins, teachers, students or content. Remove those first; a school is only deleted when it is empty.'
              : 'The school will be removed from the portal. This can’t be undone.'}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!!toDelete && occupied(toDelete)} onClick={() => toDelete && remove(toDelete)}>Delete school</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

const schema = z.object({
  name: z.string().trim().min(3, 'Enter the school’s name').max(120),
  city: z.string().trim().max(60),
  code: z.string().trim().max(12).regex(/^[A-Za-z0-9]*$/, 'Letters and numbers only'),
})
type V = z.infer<typeof schema>

function SchoolDialog({ school, onClose, onSaved }: { school: School | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const isNew = school === 'new'
  const form = useForm<V>({ resolver: zodResolver(schema), defaultValues: { name: '', city: '', code: '' } })
  useEffect(() => {
    if (school) form.reset(isNew ? { name: '', city: '', code: '' } : { name: school.name, city: school.city, code: school.code })
  }, [school, isNew, form])

  async function onSubmit(v: V) {
    try {
      if (isNew) {
        const r = await adminApi.createSchool({ name: v.name, city: v.city, code: v.code || undefined })
        toast.success(`${r.name} added`, { description: `School code ${r.code}. Next, add a school admin for it on the Admins page.` })
      } else if (school) {
        await adminApi.updateSchool(school.id, { name: v.name, city: v.city })
        toast.success('School updated')
      }
      onSaved()
      onClose()
    } catch (e) { form.setError(isNew ? 'code' : 'name', { message: apiError(e) }) }
  }

  return (
    <Dialog open={!!school} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNew ? 'Add a school' : 'Edit school'}</DialogTitle>
          <DialogDescription>{isNew ? 'A school starts empty. Add its school admin next — they can add teachers and content.' : 'Change the school’s name or city.'}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>School name</FormLabel><FormControl><Input placeholder="e.g. Sunrise Public School" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="city" render={({ field }) => (
              <FormItem><FormLabel>City</FormLabel><FormControl><Input placeholder="e.g. Chennai" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            {isNew && (
              <FormField control={form.control} name="code" render={({ field }) => (
                <FormItem>
                  <FormLabel>Short code <span className="font-normal text-muted-foreground">(optional)</span></FormLabel>
                  <FormControl><Input placeholder="e.g. SPS" className="uppercase" {...field} /></FormControl>
                  <FormDescription>Made from the name’s initials if you leave it empty.</FormDescription>
                  <FormMessage />
                </FormItem>
              )} />
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={form.formState.isSubmitting}>{isNew ? 'Add school' : 'Save'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

function CertificateDialog({ school, onClose, onSaved }: { school: School | null; onClose: () => void; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(false)
  const [minPct, setMinPct] = useState('0')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (school) { setEnabled(school.certificates_enabled); setMinPct(String(school.certificate_min_pct ?? 0)) }
  }, [school])
  const pct = Number(minPct)
  const valid = minPct.trim() !== '' && pct >= 0 && pct <= 100

  async function save() {
    if (!school || !valid) return
    setSaving(true)
    try {
      await adminApi.setCertificates(school.id, enabled, pct)
      toast.success(enabled ? `Certificates switched on for ${school.name}` : `Certificates switched off for ${school.name}`)
      onSaved()
      onClose()
    } catch (e) { toast.error('Could not save', { description: apiError(e) }) }
    finally { setSaving(false) }
  }

  return (
    <Dialog open={!!school} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Course-completion certificates</DialogTitle>
          <DialogDescription>
            When this is on, teachers at {school?.name} can print a certificate for every student who completed one of their tests.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
            <span>
              <span className="block text-sm font-semibold">Let teachers generate certificates</span>
              <span className="block text-xs text-muted-foreground">A “Certificates” button appears on their Results page, and a certificate icon next to each student who qualifies.</span>
            </span>
          </label>
          <div className={cn(!enabled && 'pointer-events-none opacity-50')}>
            <label htmlFor="cert-min" className="text-sm font-semibold">Minimum score</label>
            <div className="mt-1.5 flex items-center gap-2">
              <Input id="cert-min" type="number" min={0} max={100} step={5} value={minPct} onChange={(e) => setMinPct(e.target.value)} className="w-28" />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">0% gives a certificate to everyone who completed the test; 40% only to those who scored 40% or more.</p>
            {!valid && <p className="mt-1 text-xs text-destructive-text">Enter a number from 0 to 100.</p>}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!valid}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
