import { useState } from 'react'
import { ChevronDown, Eye, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { apiError } from '@/services/http'
import { professorApi } from '@/services/professorApi'
import type { ContentItem, ContentModule, ModuleBank } from '@/types/api'

/** One book's lessons: what students can study in Preparation, and the questions made from each. */
export function ContentModules({ item, onChange, startOpen }: { item: ContentItem; onChange: (modules: ContentModule[]) => void; startOpen: boolean }) {
  const mods = item.modules ?? []
  const [open, setOpen] = useState(startOpen)
  const [saving, setSaving] = useState(false)
  const [bank, setBank] = useState<{ m: ContentModule; data: ModuleBank | null } | null>(null)
  if (!mods.length) return null
  const on = mods.filter((m) => m.available).length

  async function set(change: Record<string, boolean>) {
    const before = mods
    setSaving(true)
    onChange(mods.map((m) => (m.id in change ? { ...m, available: change[m.id] } : m)))
    try { await professorApi.setModules(item.upload_id, change) }
    catch (e) { onChange(before); toast.error('Not saved', { description: apiError(e) }) }
    finally { setSaving(false) }
  }
  async function show(m: ContentModule, retry = false) {
    setBank({ m, data: null })
    try { const data = await professorApi.moduleBank(m.id, retry); setBank((b) => (b?.m.id === m.id ? { m, data } : b)) }
    catch (e) { setBank(null); toast.error(apiError(e)) }
  }

  return (
    <div className="border-t border-border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-sm hover:bg-muted sm:px-5">
        <span className="font-semibold">{mods.length} lessons</span>
        <span className="text-muted-foreground tabular">{on === mods.length ? 'All available to students' : `${on} available to students`}</span>
        <ChevronDown className={cn('ml-auto size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="px-4 pb-4 sm:px-5" data-tour="content-lessons">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-xl text-xs text-muted-foreground">Students can study the lessons you switch on, under Preparation. This applies to your whole school.</p>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => set(Object.fromEntries(mods.map((m) => [m.id, on !== mods.length])))}>{on === mods.length ? 'Switch all off' : 'Switch all on'}</Button>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {mods.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="text-sm font-semibold leading-snug">{m.title}</div>
                  <div className="text-xs text-muted-foreground tabular">
                    {m.label}{m.page_from ? ` · page${m.page_to && m.page_to > m.page_from ? `s ${m.page_from}–${m.page_to}` : ` ${m.page_from}`}` : ''}
                    {m.status === 'ready' ? ` · ${m.counts.flashcards} flashcards, ${m.counts.qa + m.counts.questions} questions` : m.status === 'failed' ? ' · questions not made yet' : ' · being prepared'}
                  </div>
                </div>
                {m.status === 'ready' ? <Button size="sm" variant="ghost" onClick={() => show(m)}><Eye />View questions</Button>
                  : m.status === 'failed' ? <Button size="sm" variant="ghost" onClick={() => show(m, true)}><RefreshCw />Try again</Button>
                  : <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Being prepared" />}
                <button type="button" role="switch" aria-checked={m.available} aria-label={`${m.label}, ${m.title}: available to students`} disabled={saving} onClick={() => set({ [m.id]: !m.available })}
                  className={cn('relative ml-auto h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors', m.available ? 'bg-accent' : 'bg-border-strong')}>
                  <span className={cn('absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform', m.available && 'translate-x-5')} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Dialog open={!!bank} onOpenChange={(o) => !o && setBank(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{bank?.m.title}</DialogTitle>
            <DialogDescription>{bank?.m.label}. This is what students see in Preparation.</DialogDescription>
          </DialogHeader>
          {!bank?.data ? <Loader2 className="mx-auto my-10 size-6 animate-spin text-accent" />
            : bank.data.status !== 'ready' ? <p className="py-8 text-center text-sm text-muted-foreground">The questions for this lesson are being made. Check again in a few minutes.</p>
            : (
              <Tabs defaultValue="qa">
                <TabsList>
                  <TabsTrigger value="qa">Questions and answers</TabsTrigger><TabsTrigger value="cards">Flashcards</TabsTrigger><TabsTrigger value="practice">Practice test</TabsTrigger>
                </TabsList>
                <TabsContent value="qa"><List rows={bank.data.qa.map((q) => ({ id: q.id, q: q.question, a: q.answer }))} /></TabsContent>
                <TabsContent value="cards"><List rows={bank.data.flashcards.map((q) => ({ id: q.id, q: q.question, a: q.answer }))} /></TabsContent>
                <TabsContent value="practice"><List rows={bank.data.questions.map((q) => ({ id: q.id, q: q.question,
                  a: q.type === 'mcq' ? q.options![q.correct_index!] : q.type === 'match' ? q.left!.map((l, i) => `${l} → ${q.right![i]}`).join(', ') : q.answer! }))} /></TabsContent>
              </Tabs>
            )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function List({ rows }: { rows: { id: string; q: string; a: string }[] }) {
  return (
    <ol className="mt-3 flex flex-col divide-y divide-border">
      {rows.map((r) => <li key={r.id} className="py-3"><p className="text-sm font-semibold">{r.q}</p><p className="mt-0.5 text-sm text-muted-foreground">{r.a}</p></li>)}
    </ol>
  )
}
