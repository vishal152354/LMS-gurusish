import dance from '@/assets/vini-dance.webp'
import wave from '@/assets/vini-wave.webp'
import { cn } from '@/lib/utils'

export type Mood = 'idle' | 'talk' | 'cheer' | 'think'

/** Vini the elephant, the guide. Each picture is a strip of 16 square frames that CSS steps
 *  through (see index.css, "Vini"); it stays still under prefers-reduced-motion. */
export function Vini({ mood = 'idle', size = 96, className }: { mood?: Mood; size?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('vini', `vini-${mood}`, className)} style={{ width: size, height: size }}>
      <span className="vini-frames" style={{ backgroundImage: `url(${mood === 'cheer' ? dance : wave})` }} />
    </span>
  )
}
