import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, FileText, Loader2, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { FileDropzone } from '@/components/FileDropzone'
import { PageHeader } from '@/components/PageHeader'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { fromUtc } from '@/lib/utils'
import { apiError } from '@/services/http'
import { adminApi } from '@/services/adminApi'
import { useAppSelector } from '@/store'
import type { ContentItem, PipelineStatus } from '@/types/api'
import { adminChanged } from './adminEvents'
import { useAdminScope } from './scope'

const ACCEPT = '.pdf,.docx,.txt,.md'
const MAX_MB = 20

export default function ContentPage() {
  const token = useAppSelector((s) => s.auth.admin!.token)
  const { schoolId, allSchools, every } = useAdminScope()
  const [items, setItems] = useState<ContentItem[] | null>(null)
  const [uploadPct, setUploadPct] = useState<number | null>(null)
  const [status, setStatus] = useState<Record<string, PipelineStatus>>({})
  const [toDelete, setToDelete] = useState<ContentItem | null>(null)

  const load = useCallback(async () => {
    setItems(null)
    try { setItems(await adminApi.listContent(schoolId)) } catch (e) { toast.error(apiError(e)) }
  }, [schoolId])
  useEffect(() => { load() }, [load])

  // Poll processing uploads until they're ready
  const processing = (items ?? []).filter((i) => !i.okf_ready && !i.failed).map((i) => i.upload_id).join(',')
  useEffect(() => {
    if (!processing) return
    const ids = processing.split(',')
    const t = window.setInterval(async () => {
      const entries = await Promise.all(ids.map(async (id) => [id, await adminApi.pipelineStatus(id).catch(() => null)] as const))
      setStatus((s) => ({ ...s, ...Object.fromEntries(entries.filter((e): e is readonly [string, PipelineStatus] => !!e[1])) }))
      if (entries.some(([, v]) => v?.step_name === 'Error')) load()
      if (entries.some(([, v]) => v?.okf_ready)) {
        load()
        entries.filter(([, v]) => v?.okf_ready).forEach(() => toast.success('Content ready — teachers can now build tests from it.'))
      }
    }, 2000)
    return () => window.clearInterval(t)
  }, [processing, load])

  async function upload(file: File) {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    if (!ACCEPT.split(',').includes(ext)) return toast.error('Upload a PDF, Word (.docx), text or Markdown file.')
    if (file.size > MAX_MB * 1024 * 1024) return toast.error(`That file is over ${MAX_MB} MB.`)
    setUploadPct(0)
    try {
      await adminApi.uploadContent(file, token, setUploadPct, schoolId)
      adminChanged()
      toast.success(`“${file.name}” uploaded`, { description: 'Building the knowledge graph — this takes a few minutes.' })
      load()
    } catch (e) {
      toast.error('Upload failed', { description: apiError(e) })
    } finally {
      setUploadPct(null)
    }
  }

  async function retry(item: ContentItem) {
    try {
      await adminApi.retryContent(item.upload_id)
      setStatus((s) => { const n = { ...s }; delete n[item.upload_id]; return n })
      setItems((xs) => xs?.map((x) => x.upload_id === item.upload_id ? { ...x, failed: false, percentage: 2, label: 'Starting again…' } : x) ?? null)
      toast.success('Processing again', { description: 'Scanned PDFs take a little longer — each page is read by the AI.' })
    } catch (e) { toast.error(apiError(e)) }
  }

  async function remove(item: ContentItem) {
    try {
      await adminApi.deleteContent(item.upload_id)
      adminChanged()
      setItems((xs) => xs?.filter((x) => x.upload_id !== item.upload_id) ?? null)
      toast.success('Content deleted')
    } catch (e) { toast.error(apiError(e)) }
  }

  return (
    <div className="animate-fade-up">
      <PageHeader title="Content library" description={allSchools
        ? `Course material of ${every}. Each school’s teachers only see their own school’s library. Choose a school at the top to upload for it.`
        : 'Upload course material for this school’s teachers. Pariksha builds a knowledge graph from each document; teachers tick the content they want when they create a test.'} />

      {allSchools ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          To upload, pick a school in the <span className="font-semibold text-foreground">Viewing</span> menu at the top — content always belongs to one school.
        </CardContent></Card>
      ) : <FileDropzone accept={ACCEPT} hint={`PDF, DOCX, TXT or Markdown · up to ${MAX_MB} MB`} disabled={uploadPct !== null} onFile={upload} tour="content-drop">
        {uploadPct !== null ? (
          <div className="w-full max-w-sm">
            <p className="mb-3 font-semibold">Uploading… {uploadPct}%</p>
            <Progress value={uploadPct} shimmer />
          </div>
        ) : undefined}
      </FileDropzone>}

      <div className="mt-6 flex flex-col gap-3">
        {!items && [0, 1].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        {items?.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No content yet — upload the first document above.</p>}
        {items?.map((item) => (
          <ContentRow key={item.upload_id} item={item} status={status[item.upload_id]} showSchool={allSchools}
            onRenamed={(name) => setItems((xs) => xs?.map((x) => x.upload_id === item.upload_id ? { ...x, display_name: name } : x) ?? null)}
            onDelete={() => setToDelete(item)} onRetry={() => retry(item)} />
        ))}
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{toDelete?.display_name}”?</AlertDialogTitle>
          <AlertDialogDescription>This removes the document and its knowledge graph from the library. Content that a test uses can’t be deleted until that test is.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove(toDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function ContentRow({ item, status, onRenamed, onDelete, onRetry, showSchool }: {
  item: ContentItem; status?: PipelineStatus; showSchool?: boolean; onRenamed: (n: string) => void; onDelete: () => void; onRetry: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(item.display_name)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (editing) input.current?.select() }, [editing])

  async function save() {
    const n = name.trim()
    if (!n || n === item.display_name) { setEditing(false); setName(item.display_name); return }
    setSaving(true)
    try { await adminApi.renameContent(item.upload_id, n); onRenamed(n); setEditing(false) }
    catch (e) { toast.error(apiError(e)) }
    finally { setSaving(false) }
  }

  const failed = !item.okf_ready && (item.failed || status?.step_name === 'Error')
  const pct = status?.percentage ?? item.percentage
  const label = (failed ? item.label || status?.message : status?.message || status?.step_name || item.label) || 'Queued'
  const [retrying, setRetrying] = useState(false)

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><FileText className="size-5" /></div>
        <div className="min-w-0 flex-1">
          {editing ? (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); save() }}>
              <Input ref={input} value={name} onChange={(e) => setName(e.target.value)} className="h-9 max-w-sm"
                onKeyDown={(e) => { if (e.key === 'Escape') { setEditing(false); setName(item.display_name) } }} aria-label="Display name" />
              <Button type="submit" size="icon" variant="ghost" loading={saving} aria-label="Save name"><Check /></Button>
              <Button type="button" size="icon" variant="ghost" onClick={() => { setEditing(false); setName(item.display_name) }} aria-label="Cancel"><X /></Button>
            </form>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="truncate font-semibold text-accent">{item.display_name}</span>
              <Tooltip><TooltipTrigger asChild>
                <Button size="icon" variant="ghost" className="size-7" onClick={() => setEditing(true)} aria-label="Rename"><Pencil className="size-3.5" /></Button>
              </TooltipTrigger><TooltipContent>Rename</TooltipContent></Tooltip>
              <Tooltip><TooltipTrigger asChild>
                <Button size="icon" variant="ghost" className="size-7 hover:text-destructive-text" onClick={onDelete} aria-label="Delete"><Trash2 className="size-3.5" /></Button>
              </TooltipTrigger><TooltipContent>Delete</TooltipContent></Tooltip>
            </div>
          )}
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {showSchool && item.school_name ? <span className="font-semibold text-foreground">{item.school_name} · </span> : null}
            Original: {item.filename} · Uploaded {fromUtc(item.uploaded_at).fromNow()}{item.test_count ? ` · used in ${item.test_count} test${item.test_count === 1 ? '' : 's'}` : ''}
          </p>
          {failed && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="flex items-center gap-1.5 text-xs text-destructive-text"><AlertCircle className="size-3.5 shrink-0" />{label}</p>
              <Button size="sm" variant="outline" loading={retrying}
                onClick={async () => { setRetrying(true); try { await onRetry() } finally { setRetrying(false) } }}>
                <RotateCcw />Try again
              </Button>
            </div>
          )}
          {!item.okf_ready && !failed && (
            <div className="mt-3 max-w-md">
              <div className="mb-1.5 flex justify-between text-xs text-muted-foreground"><span>{label}</span><span className="tabular">{pct}%</span></div>
              <Progress value={pct} shimmer />
            </div>
          )}
        </div>
        {item.okf_ready ? <Badge variant="success">Ready</Badge> : failed ? <Badge variant="destructive">Failed</Badge> : <Badge variant="warning"><Loader2 className="size-3 animate-spin" />Processing</Badge>}
      </CardContent>
    </Card>
  )
}
