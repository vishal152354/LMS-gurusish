import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Network, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fromUtc, initials } from '@/lib/utils'
import { adminApi } from '@/services/adminApi'
import { apiError } from '@/services/http'
import type { SchoolAdmin } from '@/types/api'
import { NewAccountDialog, ResetPasswordDialog } from './AccountDialogs'
import { adminChanged } from './adminEvents'
import { useAdminScope } from './scope'

export default function AdminsPage() {
  const [admins, setAdmins] = useState<SchoolAdmin[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [resetFor, setResetFor] = useState<SchoolAdmin | null>(null)
  const [toDelete, setToDelete] = useState<SchoolAdmin | null>(null)
  const { isSuper, isGroup, schoolId, allSchools } = useAdminScope()

  const load = useCallback(async () => {
    setAdmins(null)
    try { setAdmins(await adminApi.listAdmins(schoolId)) } catch (e) { toast.error(apiError(e)); setAdmins([]) }
  }, [schoolId])
  useEffect(() => { load() }, [load])

  async function remove(a: SchoolAdmin) {
    try {
      await adminApi.deleteAdmin(a.id)
      setAdmins((xs) => xs?.filter((x) => x.id !== a.id) ?? null)
      adminChanged()
      toast.success(`${a.display_name} removed`)
    } catch (e) { toast.error('Could not remove admin', { description: apiError(e) }) }
  }

  // The super admin account can only be changed by itself, a group admin by the super admin (or
  // themself); nobody removes their own account
  const canReset = (a: SchoolAdmin) => a.is_you || a.role === 'school' || (a.role === 'group' && isSuper)
  const canRemove = (a: SchoolAdmin) => !a.is_you && (a.role === 'school' || (a.role === 'group' && isSuper))

  return (
    <div className="animate-fade-up">
      <PageHeader title="Admins"
        description={allSchools
          ? isGroup
            ? 'You and the admins of every branch in your group. School admins manage one branch; you manage them all.'
            : 'The super admin, group admins and every school’s admins. School admins manage one school, group admins every branch in their group.'
          : 'Admins of this school. Each can manage the school’s admins, teachers, students, content and results.'}
        actions={<Button onClick={() => setAdding(true)}><Plus />{isSuper ? 'Add admin' : 'Add school admin'}</Button>} />

      <Card className="overflow-hidden">
        {!admins ? (
          <div className="flex flex-col gap-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : admins.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">No admins for this school yet — add one.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Admin</TableHead><TableHead>Username</TableHead><TableHead>Role</TableHead>
                {allSchools && <TableHead className="hidden sm:table-cell">School</TableHead>}
                <TableHead className="hidden md:table-cell">Added</TableHead><TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {admins.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Avatar className="size-8"><AvatarFallback>{initials(a.display_name)}</AvatarFallback></Avatar>
                      <span className="font-semibold">{a.display_name}</span>
                      {a.is_you && <Badge>You</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{a.username}</TableCell>
                  <TableCell>
                    {a.role === 'super'
                      ? <Badge variant="accent"><ShieldCheck className="size-3" />Super admin</Badge>
                      : a.role === 'group'
                        ? <Badge variant="accent"><Network className="size-3" />Group admin</Badge>
                        : <Badge>School admin</Badge>}
                  </TableCell>
                  {allSchools && (
                    <TableCell className="hidden sm:table-cell">
                      {a.role === 'group'
                        ? <span>{a.group_name} <span className="text-muted-foreground">· all branches</span></span>
                        : a.school_name || <span className="text-muted-foreground">All schools</span>}
                      {isSuper && a.role === 'school' && a.group_name && <div className="text-xs text-muted-foreground">{a.group_name}</div>}
                    </TableCell>
                  )}
                  <TableCell className="hidden text-muted-foreground md:table-cell">{a.created_at ? fromUtc(a.created_at).format('D MMM YYYY') : '—'}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {canReset(a) && (
                        <Button size="icon" variant="ghost" onClick={() => setResetFor(a)} aria-label={`Reset password for ${a.display_name}`} title="Reset password"><KeyRound /></Button>
                      )}
                      {canRemove(a) && (
                        <Button size="icon" variant="ghost" className="hover:text-destructive-text" onClick={() => setToDelete(a)}
                          aria-label={`Remove ${a.display_name}`} title="Remove"><Trash2 /></Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <NewAccountDialog open={adding} kind="admin" onClose={() => setAdding(false)} onCreated={() => { load(); adminChanged() }} />
      <ResetPasswordDialog account={resetFor} onClose={() => setResetFor(null)} save={(pw) => adminApi.resetAdminPassword(resetFor!.id, pw)} />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Remove {toDelete?.display_name}?</AlertDialogTitle>
          <AlertDialogDescription>They will no longer be able to sign in to the admin console. This can’t be undone.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove(toDelete)}>Remove admin</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
