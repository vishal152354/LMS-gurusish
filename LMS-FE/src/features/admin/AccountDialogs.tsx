import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { adminApi } from '@/services/adminApi'
import { apiError } from '@/services/http'
import type { NewAccount, School } from '@/types/api'
import { useAdminScope } from './scope'

const password = z.string().min(8, 'At least 8 characters').max(128)

/** Schools for the super admin's pickers (loaded once per dialog open). */
export function useSchools(enabled: boolean) {
  const [schools, setSchools] = useState<School[]>([])
  useEffect(() => {
    if (enabled) adminApi.listSchools().then(setSchools).catch(() => setSchools([]))
  }, [enabled])
  return schools
}

/** Create a teacher or a school admin. The school is the one in view; a super admin looking
 *  at every school picks it in the form. */
export function NewAccountDialog({ open, kind, onClose, onCreated }: {
  open: boolean; kind: 'teacher' | 'admin'; onClose: () => void; onCreated: () => void
}) {
  const { schoolId, allSchools } = useAdminScope()
  const schools = useSchools(open && allSchools)
  const schema = z.object({
    display_name: z.string().trim().min(2, 'Enter their name').max(80),
    username: z.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/, '3–40 letters, numbers, dots, dashes or underscores'),
    password,
    school_id: allSchools ? z.string().min(1, 'Choose a school') : z.string().optional(),
  })
  type V = z.infer<typeof schema>
  const form = useForm<V>({ resolver: zodResolver(schema), defaultValues: { display_name: '', username: '', password: '', school_id: '' } })
  useEffect(() => { if (open) form.reset({ display_name: '', username: '', password: '', school_id: '' }) }, [open, form])
  const label = kind === 'teacher' ? 'teacher' : 'school admin'

  async function onSubmit(v: V) {
    const body: NewAccount = { display_name: v.display_name, username: v.username, password: v.password,
      school_id: allSchools ? v.school_id : schoolId }
    try {
      await (kind === 'teacher' ? adminApi.createTeacher(body) : adminApi.createAdmin(body))
      toast.success(`${v.display_name} added`, { description: `They can sign in on the ${kind === 'teacher' ? 'Teacher' : 'Admin'} tab as ${v.username}.` })
      onCreated()
      onClose()
    } catch (e) {
      const msg = apiError(e)
      form.setError(/username/i.test(msg) ? 'username' : 'password', { message: msg })
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a {label}</DialogTitle>
          <DialogDescription>
            {kind === 'teacher'
              ? 'Teachers create tests from their school’s content library and see their own students’ results.'
              : 'School admins manage one school: its admins, teachers, students, content and results.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
            {allSchools && (
              <FormField control={form.control} name="school_id" render={({ field }) => (
                <FormItem>
                  <FormLabel>School</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Choose a school" /></SelectTrigger></FormControl>
                    <SelectContent>{schools.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
            )}
            <FormField control={form.control} name="display_name" render={({ field }) => (
              <FormItem><FormLabel>Full name</FormLabel><FormControl><Input placeholder="e.g. Priya Raman" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="username" render={({ field }) => (
              <FormItem><FormLabel>Username</FormLabel><FormControl><Input autoComplete="off" placeholder="e.g. priya.raman" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="password" render={({ field }) => (
              <FormItem>
                <FormLabel>Password</FormLabel>
                <FormControl><Input type="password" autoComplete="new-password" {...field} /></FormControl>
                <FormDescription>Share it with them privately; they can ask an admin to reset it later.</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={form.formState.isSubmitting}>Add {label}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

/** Set a new password for a teacher or admin account. */
export function ResetPasswordDialog({ account, onClose, save }: {
  account: { display_name: string; username: string } | null
  onClose: () => void
  save: (password: string) => Promise<unknown>
}) {
  const form = useForm<{ password: string }>({ resolver: zodResolver(z.object({ password })), defaultValues: { password: '' } })
  useEffect(() => { if (account) form.reset({ password: '' }) }, [account, form])

  async function onSubmit(v: { password: string }) {
    if (!account) return
    try {
      await save(v.password)
      toast.success(`Password changed for ${account.display_name}`)
      onClose()
    } catch (e) { form.setError('password', { message: apiError(e) }) }
  }

  return (
    <Dialog open={!!account} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>Set a new password for {account?.display_name} ({account?.username}). Their current sessions will sign out.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
            <FormField control={form.control} name="password" render={({ field }) => (
              <FormItem><FormLabel>New password</FormLabel><FormControl><Input type="password" autoComplete="new-password" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={form.formState.isSubmitting}>Save password</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
