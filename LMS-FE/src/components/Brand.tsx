import { cn } from '@/lib/utils'

// Official Gurusish logo. The white-wordmark version shows on the coloured header bars, the blue one elsewhere.
export function Brand({ className, subtitle }: { className?: string; subtitle?: string }) {
  const src = (name: string) => `${import.meta.env.BASE_URL}${name}`
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <img src={src('gurusish-logo-light.png?v=2')} alt="Gurusish" className="logo-on-light h-11 w-auto shrink-0" />
      <img src={src('gurusish-logo-dark.png?v=2')} alt="Gurusish" className="logo-on-dark h-11 w-auto shrink-0" />
      <div className="h-8 w-px bg-current opacity-30" aria-hidden="true" />
      <div className="leading-tight">
        <div className="text-sm font-semibold">Pariksha</div>
        <div className="text-xs text-muted-foreground">{subtitle ?? 'AI assessment'}</div>
      </div>
    </div>
  )
}
