import React from 'react'
import { Scissors } from 'lucide-react'
import { useSolutionConfig } from '../contexts/SolutionConfigContext'

const FADE_MS = 280
const PURPLE = 'var(--brand-primary, #8B5CF6)'

/**
 * Full-screen premium loading overlay — single purple brand color only.
 */
export default function PreparingWebsite({
  title,
  message = 'Preparing your experience…',
  exiting = false,
  fullscreen = true,
}) {
  const { business } = useSolutionConfig()
  const resolvedTitle = title || business?.businessName || 'Salon'
  const shellClass = fullscreen
    ? `fixed inset-0 z-[9999] flex min-h-screen flex-col items-center justify-center bg-white/60 backdrop-blur-sm transition-opacity ease-out ${
        exiting ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`
    : `flex min-h-[50vh] w-full flex-col items-center justify-center bg-white/60 backdrop-blur-sm transition-opacity ease-out ${
        exiting ? 'opacity-0' : 'opacity-100'
      }`

  return (
    <div
      className={shellClass}
      style={{ transitionDuration: `${FADE_MS}ms` }}
      role="status"
      aria-live="polite"
      aria-busy={!exiting}
    >
      <div className="flex flex-col items-center px-6 text-center">
        <div className="relative mb-6">
          <div
            className="absolute -inset-2 animate-pulse rounded-full"
            style={{ backgroundColor: PURPLE, opacity: 0.12 }}
          />
          <div
            className="relative flex h-16 w-16 items-center justify-center rounded-full shadow-lg"
            style={{
              backgroundColor: PURPLE,
              boxShadow: `0 10px 28px color-mix(in srgb, ${PURPLE} 35%, transparent)`,
              border: `4px solid color-mix(in srgb, ${PURPLE} 25%, transparent)`,
            }}
          >
            <Scissors className="h-8 w-8 text-white" aria-hidden />
          </div>
          <div
            className="absolute -inset-1 animate-spin rounded-full border-2 border-transparent"
            style={{ borderTopColor: PURPLE }}
          />
        </div>

        <p
          className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] sm:text-[11px]"
          style={{ color: PURPLE }}
        >
          Premium Salon Experience
        </p>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: PURPLE }}>
          {resolvedTitle}
        </h1>
        <p className="mt-2 max-w-xs text-sm sm:text-base" style={{ color: PURPLE }}>
          {message}
        </p>

        <div className="mt-8 flex items-center gap-1.5" aria-hidden>
          <span className="h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:-0.3s]" style={{ backgroundColor: PURPLE }} />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:-0.15s]" style={{ backgroundColor: PURPLE }} />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full" style={{ backgroundColor: PURPLE }} />
        </div>
      </div>
    </div>
  )
}

export { FADE_MS as PREPARING_WEBSITE_FADE_MS }
