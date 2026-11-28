import React from 'react'
import { X } from 'lucide-react'
import { Locale, useI18n } from '../i18n'

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'purple'

const toneStyles: Record<Tone, string> = {
  neutral: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
  accent: 'bg-[var(--accent-soft)] text-[var(--accent)]',
  success: 'bg-[var(--success-soft)] text-[var(--success)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  purple: 'bg-[var(--purple-soft)] text-[var(--purple)]',
}

export function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${toneStyles[tone]}`}>
      {children}
    </span>
  )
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

export function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="flex items-center justify-between px-5 sm:px-6 py-3.5 sm:py-4 border-b border-[var(--border-default)] shrink-0">
          <div className="min-w-0 pr-2">
            <h3 className="text-base font-semibold text-[var(--text-primary)] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] shrink-0">
            <X size={18} />
          </button>
        </div>
        <div className="p-5 sm:p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

export function LangSwitcher({ onChange }: { onChange?: (l: Locale) => void }) {
  const { locale, setLocale } = useI18n()
  const opts: { code: Locale; label: string }[] = [
    { code: 'en', label: 'EN' },
    { code: 'ru', label: 'RU' },
    { code: 'ko', label: 'KO' },
  ]
  return (
    <div className="inline-flex items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5">
      {opts.map((o) => (
        <button
          key={o.code}
          onClick={() => {
            setLocale(o.code)
            onChange?.(o.code)
          }}
          className={`px-2 py-0.5 text-xs font-medium rounded transition-colors ${
            locale === o.code
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
