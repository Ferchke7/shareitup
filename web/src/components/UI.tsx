import React from 'react'
import { X } from 'lucide-react'
import { Locale, useI18n } from '../i18n'

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'purple' | 'wikilink'

const toneStyles: Record<Tone, string> = {
  neutral: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
  accent: 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
  success: 'bg-[var(--success-soft)] text-[var(--success)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  purple: 'bg-[var(--purple-soft)] text-[var(--purple)]',
  wikilink: 'bg-[var(--wikilink-soft)] text-[var(--wikilink)]',
}

export function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${toneStyles[tone]}`}>
      {children}
    </span>
  )
}

export function Kbd({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <kbd className={`kbd ${className}`}>{children}</kbd>
}

export function ProgressBar({ percent, color = 'var(--accent)', height = 6 }: { percent: number; color?: string; height?: number }) {
  const pct = Math.max(0, Math.min(100, percent))
  return (
    <div className="w-full rounded-full overflow-hidden bg-[var(--bg-hover)]" style={{ height }}>
      {pct > 0 && (
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${pct}%`, background: color }}
        />
      )}
    </div>
  )
}

export function ProgressRing({ percent, size = 40, color = 'var(--accent)' }: { percent: number; size?: number; color?: string }) {
  const r = (size - 6) / 2
  const c = 2 * Math.PI * r
  const offset = c - (Math.max(0, Math.min(100, percent)) / 100) * c
  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-hover)" strokeWidth={3.5} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={3.5}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute text-[11px] font-semibold text-[var(--text-primary)]">{percent}</span>
    </div>
  )
}

export function Avatar({
  name,
  src,
  color,
  size = 28,
}: {
  name: string
  src?: string
  color?: string
  size?: number
}) {
  const [imgErr, setImgErr] = React.useState(false)
  React.useEffect(() => {
    setImgErr(false)
  }, [src])

  if (src && !imgErr) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setImgErr(true)}
        className="inline-block rounded-full object-cover shrink-0 bg-[var(--bg-subtle)]"
        style={{ width: size, height: size }}
      />
    )
  }

  const parts = (name || '?').trim().split(/\s+/)
  const initials = parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : (name || '?').slice(0, 2).toUpperCase()
  const tones = [
    ['var(--accent-soft)', 'var(--accent)'],
    ['var(--success-soft)', 'var(--success)'],
    ['var(--purple-soft)', 'var(--purple)'],
    ['var(--warning-soft)', 'var(--warning)'],
  ]
  const idx = (name || '').split('').reduce((a, b) => a + b.charCodeAt(0), 0) % tones.length
  return (
    <div
      className="inline-flex items-center justify-center rounded-full font-semibold shrink-0"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.38)),
        background: color || tones[idx][0],
        color: color ? '#ffffff' : tones[idx][1],
      }}
    >
      {initials}
    </div>
  )
}

export function Modal({
  title,
  subtitle,
  eyebrow,
  badge,
  size = 'md',
  noBodyPadding = false,
  onClose,
  children,
}: {
  title?: string
  subtitle?: string
  eyebrow?: React.ReactNode
  badge?: React.ReactNode
  size?: 'md' | 'lg' | 'xl'
  noBodyPadding?: boolean
  onClose: () => void
  children: React.ReactNode
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const maxW = size === 'xl' ? 'sm:max-w-[1020px]' : size === 'lg' ? 'sm:max-w-[640px]' : 'sm:max-w-[520px]'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center ui-overlay sm:p-4" onClick={onClose}>
      <div
        className={`w-full ${maxW} rounded-t-2xl sm:rounded-2xl ui-modal overflow-hidden max-h-[92dvh] flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        {(title || eyebrow) && (
          <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3.5 border-b border-[var(--border-default)] shrink-0">
            <div className="min-w-0 flex-1">
              {eyebrow && (
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] mb-0.5">
                  {eyebrow}
                  {badge}
                </div>
              )}
              {title && (
                <div className="flex items-center gap-2">
                  <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] truncate">{title}</h3>
                  {!eyebrow && badge}
                </div>
              )}
              {subtitle && <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Kbd className="hidden sm:inline-flex">ESC</Kbd>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
        <div className={`${noBodyPadding ? '' : 'p-5 sm:p-6'} overflow-y-auto`}>{children}</div>
      </div>
    </div>
  )
}

export function LangSwitcher({ onChange }: { onChange?: (l: Locale) => void }) {
  const { locale, setLocale } = useI18n()
  const opts: { code: Locale; label: string; title: string }[] = [
    { code: 'ko', label: '한국어', title: '한국어 (Korean)' },
    { code: 'en', label: 'EN', title: 'English' },
    { code: 'ru', label: 'RU', title: 'Русский' },
  ]
  return (
    <div className="inline-flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 shadow-2xs">
      {opts.map((o) => (
        <button
          key={o.code}
          type="button"
          title={o.title}
          onClick={() => {
            setLocale(o.code)
            onChange?.(o.code)
          }}
          className={`px-2 py-0.5 text-[11px] font-semibold rounded-[5px] transition-all ${
            locale === o.code
              ? 'bg-[var(--accent)] text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]/60'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
