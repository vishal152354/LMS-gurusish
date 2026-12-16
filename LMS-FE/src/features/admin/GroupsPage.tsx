import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Building2, Network, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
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
import type { School, SchoolGroup } from '@/types/api'
import { adminChanged } from './adminEvents'
import { useAdminScope } from './scope'

const tone = (pct: number | null) =>
  pct === null ? 'text-muted-foreground' : pct >= 60 ? 'text-success-text' : pct >= 40 ? 'text-warning-text' : 'text-destructive-text'

/** Super admin: school groups — branches of one school (e.g. every Sunrise Public School), each
 *  run by a group admin who sees and manages all of its branches. */
export default function GroupsPage() {
  const { isSuper } = useAdminScope()
  const [groups, setGroups] = useState<SchoolGroup[] | null>(null)
  const [editing, setEditing] = useState<SchoolGroup | 'new' | null>(null)
  const [toDelete, setToDelete] = useState<SchoolGroup | null>(null)
  const dispatch = useAppDispatch()
  const navigate = useNavigate()

  const load = useCallback(async () => {
    try { setGroups(await adminApi.listGroups()) } catch (e) { toast.error(apiError(e)); setGroups([]) }
  }, [])
  useEffect(() => { if (isSuper) load() }, [load, isSuper])

  if (!isSuper) return <Navigate to="/admin" replace />

  const openSchool = (id: string) => { dispatch(adminViewSchoolSet(id)); navigate('/admin/teachers') }

  async function remove(g: SchoolGroup) {
    try {
      await adminApi.deleteGroup(g.id)
      setGroups((xs) => xs?.filter((x) => x.id !== g.id) ?? null)
      adminChanged()
      toast.success(`${g.name} deleted`, { description: 'Its schools are still on the portal, just not in a group.' })
    } catch (e) { toast.error('Could not delete the group', { description: apiError(e) }) }
  }

  return (
    <div className="animate-fade-up">
      <PageHeader title="School groups"
        description="Group the branches of one school together — for example every Sunrise Public School. A group admin sees and manages every branch in their group: its schools, admins, teachers, students, content and results."
        actions={<Button onClick={() => setEditing('new')}><Plus />Add group</Button>} />

      <div className="grid gap-4 md:grid-cols-2">
        {!groups && [0, 1].map((i) => <Skeleton key={i} className="h-56 rounded-xl" />)}
        {groups?.length === 0 && (
          <Card className="md:col-span-2"><CardContent className="p-10 text-center text-sm text-muted-foreground">
            No school groups yet. Add one, put the branches of a school in it, then add a group admin on the Admins page.
          </CardContent></Card>
        )}
        {groups?.map((g) => (
          <Card key={g.id} className="transition-colors hover:border-border-strong">
            <CardContent className="flex flex-col gap-4 p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"><Network className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-lg font-semibold">{g.name}</h3>
                    <Badge variant="accent">{g.code}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">{g.schools.length} {g.schools.length === 1 ? 'branch' : 'branches'}</p>
                </div>
                <div className="flex">
                  <Button size="icon" variant="ghost" className="size-8" onClick={() => setEditing(g)} aria-label={`Edit ${g.name}`} title="Edit"><Pencil /></Button>
                  <Button size="icon" variant="ghost" className="size-8 hover:text-destructive-text" onClick={() => setToDelete(g)}
                    aria-label={`Delete ${g.name}`} title="Delete"><Trash2 /></Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {g.schools.length === 0 && <span className="text-sm text-muted-foreground">No branches yet — edit the group to add schools.</span>}
                {g.schools.map((s) => (
                  <button key={s.id} type="button" onClick={() => openSchool(s.id)} title={`Open ${s.name}`}
                    className="flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-sm transition-colors hover:border-accent/40 hover:bg-accent-soft">
                    <Building2 className="size-3.5 text-muted-foreground" />{s.name}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-2">
                {([['Teachers', g.teachers], ['Students', g.students], ['Tests', g.tests], ['Attempts', g.attempts]] as const).map(([label, n]) => (
                  <div key={label} className="rounded-lg border border-border bg-muted/50 px-2 py-2">
                    <div className="text-lg font-bold tabular">{n}</div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-muted-foreground" />
                  {g.admins.length
                    ? g.admins.map((a) => `${a.display_name} (${a.username})`).join(', ')
                    : <span className="text-muted-foreground">No group admin yet — add one on the Admins page</span>}
                </span>
                <span>
                  Average score{' '}
                  <span className={cn('font-semibold tabular', tone(g.average_pct))}>{g.average_pct === null ? '—' : `${g.average_pct}%`}</span>
                </span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <GroupDialog group={editing} onClose={() => setEditing(null)} onSaved={() => { load(); adminChanged() }} />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete {toDelete?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {toDelete && toDelete.admins.length
              ? 'This group still has a group admin. Remove them on the Admins page first.'
              : 'The group is removed. Its schools and all their data stay on the portal; they just aren’t in a group any more.'}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!!toDelete && toDelete.admins.length > 0} onClick={() => toDelete && remove(toDelete)}>Delete group</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

const schema = z.object({
  name: z.string().trim().min(3, 'Enter the group’s name').max(120),
  code: z.string().trim().max(12).regex(/^[A-Za-z0-9]*$/, 'Letters and numbers only'),
})
type V = z.infer<typeof schema>

function GroupDialog({ group, onClose, onSaved }: { group: SchoolGroup | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const isNew = group === 'new'
  const [schools, setSchools] = useState<School[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const form = useForm<V>({ resolver: zodResolver(schema), defaultValues: { name: '', code: '' } })
  useEffect(() => {
    if (!group) return
    form.reset(isNew ? { name: '', code: '' } : { name: group.name, code: group.code })
    setPicked(new Set(isNew ? [] : group.schools.map((s) => s.id)))
    adminApi.listSchools().then(setSchools).catch(() => setSchools([]))
  }, [group, isNew, form])

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const thisId = isNew || !group ? null : group.id

  async function onSubmit(v: V) {
    try {
      if (isNew) {
        const r = await adminApi.createGroup({ name: v.name, code: v.code || undefined, school_ids: [...picked] })
        toast.success(`${r.name} added`, { description: 'Next, add a group admin for it on the Admins page.' })
      } else if (group) {
        await adminApi.updateGroup(group.id, { name: v.name, school_ids: [...picked] })
        toast.success('Group updated')
      }
      onSaved()
      onClose()
    } catch (e) { form.setError(isNew ? 'code' : 'name', { message: apiError(e) }) }
  }

  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNew ? 'Add a school group' : 'Edit school group'}</DialogTitle>
          <DialogDescription>Name the group and tick its branches. A school can be in one group at a time.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Group name</FormLabel><FormControl><Input placeholder="e.g. Sunrise Public School group" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            {isNew && (
              <FormField control={form.control} name="code" render={({ field }) => (
                <FormItem>
                  <FormLabel>Short code <span className="font-normal text-muted-foreground">(optional)</span></FormLabel>
                  <FormControl><Input placeholder="e.g. SUNRISE" className="uppercase" {...field} /></FormControl>
                  <FormDescription>Made from the name’s initials if you leave it empty.</FormDescription>
                  <FormMessage />
                </FormItem>
              )} />
            )}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">Branches <span className="font-normal text-muted-foreground">({picked.size} chosen)</span></span>
              <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
                {schools.length === 0 && <p className="p-4 text-sm text-muted-foreground">Loading schools…</p>}
                {schools.map((s) => {
                  const elsewhere = s.group_id && s.group_id !== thisId
                  return (
                    <label key={s.id} className="flex cursor-pointer items-center gap-3 border-b border-border px-3 py-2 last:border-b-0 hover:bg-muted/50">
                      <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} className="size-4 accent-[var(--color-accent)]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{s.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[s.city, elsewhere ? `now in ${s.group_name} — ticking moves it here` : ''].filter(Boolean).join(' · ') || s.code}
                        </span>
                      </span>
                      <Badge>{s.code}</Badge>
                    </label>
                  )
                })}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={form.formState.isSubmitting}>{isNew ? 'Add group' : 'Save'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
