import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import moment from 'moment'
import { ArrowLeft, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { fromUtc } from '@/lib/utils'
import { apiError } from '@/services/http'
import type { Certificate, CertificateBatch } from '@/types/api'

/** Course-completion certificates, ready to print or save as PDF (one A4 landscape page each).
 *  Used by teachers (a whole class, or one student) and by students (their own certificate). */
export function CertificatePrintPage({ load, backTo, backLabel, single = false }: {
  load: () => Promise<CertificateBatch>
  backTo: string
  backLabel: string
  single?: boolean          // one student's certificate: hide class-wide notes
}) {
  const [batch, setBatch] = useState<CertificateBatch | null>(null)
  const [error, setError] = useState('')
  const [showScore, setShowScore] = useState(true)

  useEffect(() => {
    load().then(setBatch).catch((e) => setError(apiError(e)))
    // load is recreated each render by the caller; the page loads once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!batch) return
    const prev = document.title
    const one = batch.certificates.length === 1 ? batch.certificates[0] : null
    document.title = one ? `Certificate — ${one.name} — ${batch.test_title}` : `Certificates — ${batch.test_title}`
    return () => { document.title = prev }
  }, [batch])

  return (
    <div className="cert-screen min-h-screen bg-muted/60">
      <style>{PRINT_CSS}</style>
      <div className="cert-toolbar sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <Button asChild variant="ghost" size="sm"><Link to={backTo}><ArrowLeft />{backLabel}</Link></Button>
          <div className="min-w-[14rem] flex-1">
            <p className="truncate font-semibold">{batch ? batch.test_title : 'Certificates'}</p>
            {batch && (
              <p className="text-xs text-muted-foreground">
                {batch.certificates.length} certificate{batch.certificates.length === 1 ? '' : 's'}
                {!single && batch.min_pct > 0 && ` · students scoring ${batch.min_pct}% or more`}
                {!single && batch.below_minimum > 0 && ` · ${batch.below_minimum} below the minimum not included`}
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showScore} onChange={(e) => setShowScore(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            Show score
          </label>
          <Button onClick={() => window.print()} disabled={!batch?.certificates.length}><Printer />Print / Save as PDF</Button>
        </div>
      </div>

      <div className="mx-auto flex max-w-5xl flex-col items-center gap-8 px-4 py-8">
        {error && <p className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">{error}</p>}
        {!batch && !error && <Skeleton className="aspect-[297/210] w-full max-w-4xl rounded-xl" />}
        {batch?.certificates.length === 0 && (
          <p className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            No student qualifies yet — certificates are for students who completed this test
            {batch.min_pct > 0 ? ` with at least ${batch.min_pct}%` : ''}.
          </p>
        )}
        {batch?.certificates.map((c) => <CertificateSheet key={c.certificate_id} batch={batch} cert={c} showScore={showScore} />)}
        {batch && batch.certificates.length > 0 && (
          <p className="cert-toolbar text-center text-xs text-muted-foreground">
            Tip: in the print dialog choose “Save as PDF”, landscape, and turn on “Background graphics” for the colours.
          </p>
        )}
      </div>
    </div>
  )
}

function CertificateSheet({ batch, cert, showScore }: { batch: CertificateBatch; cert: Certificate; showScore: boolean }) {
  const date = cert.completed_at ? fromUtc(cert.completed_at) : moment(batch.test_date)
  const course = batch.course && batch.course !== batch.test_title ? batch.course : ''
  return (
    <section className="cert-page w-full max-w-4xl" aria-label={`Certificate for ${cert.name}`}>
      <div className="cert-sheet">
        <div className="cert-frame">
          <header className="cert-head">
            <img src={`${import.meta.env.BASE_URL}gurusish-logo-mark.png`} alt="" className="cert-logo" />
            <div>
              <div className="cert-school">{batch.school_name}</div>
              {batch.school_city && <div className="cert-city">{batch.school_city}</div>}
            </div>
          </header>

          <div className="cert-kicker">Certificate of Completion</div>
          <p className="cert-lead">This is to certify that</p>
          <div className="cert-name">{cert.name}</div>
          <p className="cert-roll">Roll number {cert.roll_number}</p>
          <p className="cert-body">
            has successfully completed the assessment <strong>{batch.test_title}</strong>
            {course && <> in <strong>{course}</strong></>}
            {showScore && <>, scoring <strong>{cert.marks} out of {cert.max_marks}</strong> ({cert.percentage}%){cert.grade ? <> — <strong>{cert.grade}</strong></> : null}</>}.
          </p>

          <footer className="cert-foot">
            <div className="cert-sign">
              <div className="cert-sign-name">{batch.teacher_name}</div>
              <div className="cert-sign-line" />
              <div className="cert-sign-role">Teacher</div>
            </div>
            <div className="cert-seal" aria-hidden="true">
              <div className="cert-seal-inner">PARIKSHA<br /><span>{batch.school_code || 'GURUSISH'}</span></div>
            </div>
            <div className="cert-sign">
              <div className="cert-sign-name">{date.format('D MMMM YYYY')}</div>
              <div className="cert-sign-line" />
              <div className="cert-sign-role">Date of completion</div>
            </div>
          </footer>
          <div className="cert-id">Certificate ID {cert.certificate_id} · Issued through Gurusish Pariksha</div>
        </div>
      </div>
    </section>
  )
}

// Fixed colours (not theme tokens): a certificate should look the same on screen, in dark mode and on paper.
const PRINT_CSS = `
.cert-sheet { aspect-ratio: 297 / 210; background: #fffdf7; padding: 2.2%; box-shadow: 0 12px 40px rgb(30 20 80 / .18); border-radius: 6px;
  color: #241c4a; font-family: 'Poppins', system-ui, sans-serif; container-type: inline-size; }
.cert-frame { position: relative; height: 100%; border: 0.35cqw solid #5a4fc0; outline: 0.12cqw solid #e7b54a; outline-offset: -1.1cqw;
  background: radial-gradient(circle at 50% 42%, rgb(90 79 192 / .07), transparent 60%),
              linear-gradient(135deg, rgb(231 181 74 / .10), transparent 30%, transparent 70%, rgb(90 79 192 / .08));
  display: flex; flex-direction: column; align-items: center; text-align: center; padding: 3.2cqw 6cqw 2cqw; }
.cert-head { display: flex; align-items: center; gap: 1.4cqw; }
.cert-logo { width: 5.2cqw; height: 5.2cqw; }
.cert-school { font-size: 2.2cqw; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; text-align: left; }
.cert-city { font-size: 1.3cqw; color: #6b6491; text-align: left; }
.cert-kicker { margin-top: 2.6cqw; font-family: Georgia, 'Times New Roman', serif; font-size: 4.4cqw; font-weight: 700; color: #5a4fc0; letter-spacing: .02em; }
.cert-lead { margin-top: 1.4cqw; font-size: 1.6cqw; color: #6b6491; }
.cert-name { margin-top: .6cqw; font-family: Georgia, 'Times New Roman', serif; font-style: italic; font-size: 4.8cqw; font-weight: 700; color: #241c4a;
  padding: 0 3cqw .4cqw; border-bottom: .15cqw solid #e7b54a; line-height: 1.2; max-width: 100%; }
.cert-roll { margin-top: .8cqw; font-size: 1.3cqw; color: #6b6491; letter-spacing: .05em; }
.cert-body { margin-top: 1.6cqw; max-width: 80%; font-size: 1.75cqw; line-height: 1.55; }
.cert-body strong { color: #241c4a; }
.cert-foot { margin-top: auto; width: 100%; display: flex; align-items: flex-end; justify-content: space-between; gap: 2cqw; }
.cert-sign { width: 28%; }
.cert-sign-name { font-size: 1.6cqw; font-weight: 600; }
.cert-sign-line { margin: .5cqw 0; border-top: .12cqw solid #241c4a; }
.cert-sign-role { font-size: 1.2cqw; color: #6b6491; text-transform: uppercase; letter-spacing: .08em; }
.cert-seal { width: 10cqw; height: 10cqw; border-radius: 50%; background: radial-gradient(circle, #f3cf7a, #d9a238); display: grid; place-items: center;
  box-shadow: inset 0 0 0 .5cqw rgb(255 255 255 / .45), 0 .3cqw .8cqw rgb(0 0 0 / .15); }
.cert-seal-inner { color: #5c3d06; font-size: 1.15cqw; font-weight: 800; letter-spacing: .12em; line-height: 1.4; }
.cert-seal-inner span { font-size: 1cqw; letter-spacing: .08em; }
.cert-id { margin-top: 1.2cqw; font-size: 1cqw; color: #8a84ad; letter-spacing: .06em; }

@media print {
  @page { size: A4 landscape; margin: 0; }
  html, body { background: #fff !important; }
  body * { visibility: hidden; }
  .cert-screen, .cert-screen * { visibility: visible; }
  .cert-screen { position: absolute; inset: 0; background: #fff !important; }
  .cert-toolbar { display: none !important; }
  .cert-screen > div { padding: 0 !important; gap: 0 !important; max-width: none !important; }
  .cert-page { max-width: none !important; width: 297mm !important; height: 210mm; page-break-after: always; break-after: page; }
  .cert-page:last-of-type { page-break-after: auto; break-after: auto; }
  .cert-sheet { width: 297mm; height: 210mm; aspect-ratio: auto; box-shadow: none; border-radius: 0;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`
