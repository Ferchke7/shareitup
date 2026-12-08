import React, { useEffect, useState } from 'react'
import { BookOpen, Monitor, ListChecks, Clock, Target, Check, Plus, Flame, Sparkles } from 'lucide-react'
import { api, CalendarSettings, PlanningProfile } from '../lib/api'
import { useI18n } from '../i18n'
import { Badge, Kbd } from '../components/UI'

const DAYS = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' },
] as const

const PRESETS: { id: string; title: string; sub: string; hours: Record<string, number>; wip: number; buf: number }[] = [
  {
    id: 'student',
    title: '🎓 Student Rhythm',
    sub: '12.0h / wk · Balanced',
    hours: { mon: 2, tue: 2, wed: 1.5, thu: 2, fri: 1.5, sat: 3, sun: 0 },
    wip: 2,
    buf: 15,
  },
  {
    id: 'working',
    title: '💼 Working Dev',
    sub: '8.0h / wk · Evenings',
    hours: { mon: 1, tue: 1, wed: 1, thu: 1, fri: 1, sat: 2, sun: 1 },
    wip: 2,
    buf: 15,
  },
  {
    id: 'sprint',
    title: '🔥 Exam Sprint',
    sub: '18.0h / wk · High focus',
    hours: { mon: 2.5, tue: 2.5, wed: 2.5, thu: 2.5, fri: 2.5, sat: 3.5, sun: 2 },
    wip: 2,
    buf: 10,
  },
  {
    id: 'weekends',
    title: '🌙 Weekends Only',
    sub: '6.0h / wk · Sat–Sun',
    hours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 3.5, sun: 2.5 },
    wip: 1,
    buf: 20,
  },
]

function sumHours(wh: Record<string, number>): number {
  return DAYS.reduce((acc, d) => acc + (Number(wh[d.key]) || 0), 0)
}

export function PlanningProfilePage() {
  const { t } = useI18n()
  const [prof, setProf] = useState<PlanningProfile | null>(null)
  const [savedCal, setSavedCal] = useState<CalendarSettings | null>(null)
  const [cal, setCal] = useState<CalendarSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedOk, setSavedOk] = useState(false)
  const [pagesInput, setPagesInput] = useState(450)

  // Inline Day-off form
  const [offDate, setOffDate] = useState('')
  const [offHrs, setOffHrs] = useState('0')
  const [offReason, setOffReason] = useState('')

  useEffect(() => {
    Promise.all([api.profile(), api.calendar().catch(() => null)]).then(([p, c]) => {
      setProf(p)
      const fallback: CalendarSettings = c || {
        weekly_hours: { mon: 2, tue: 2, wed: 1.5, thu: 2, fri: 1.5, sat: 3, sun: 0 },
        wip_limit: p.optimal_wip || 2,
        safety_buffer_pct: 15,
        pace_factor: p.pace_factor || 1,
        auto_replan: true,
        days_off: [],
      }
      setSavedCal(fallback)
      setCal(fallback)
    })
  }, [])

  if (!prof || !cal || !savedCal) {
    return <div className="p-8 text-sm text-[var(--text-tertiary)]">Loading Planning Studio…</div>
  }

  const pageSpeed = prof.unit_speeds.find((u) => u.unit === 'pages')?.units_per_hour || 14
  const estHours = Math.round((pagesInput / pageSpeed) * 10) / 10

  const beforeWk = Math.max(0.5, sumHours(savedCal.weekly_hours))
  const newWk = sumHours(cal.weekly_hours)
  const maxDayHrs = Math.max(4, ...DAYS.map((d) => Number(cal.weekly_hours[d.key]) || 0))
  const peakDay = DAYS.reduce((best, d) => ((cal.weekly_hours[d.key] || 0) > (cal.weekly_hours[best] || 0) ? d.key : best), 'mon')

  const isDirty = JSON.stringify(cal) !== JSON.stringify(savedCal)
  const beforeWks = (estHours / beforeWk).toFixed(1)
  const newWks = newWk > 0 ? (estHours / newWk).toFixed(1) : '∞'

  const setDayHours = (key: string, val: number) => {
    const clamped = Math.max(0, Math.min(8, Math.round(val * 2) / 2))
    setCal({ ...cal, weekly_hours: { ...cal.weekly_hours, [key]: clamped } })
    setSavedOk(false)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await api.saveCalendar(cal)
      setSavedCal(res)
      setCal(res)
      setSavedOk(true)
      window.setTimeout(() => setSavedOk(false), 2600)
    } finally {
      setSaving(false)
    }
  }

  const addDayOff = () => {
    if (!offDate) return
    const next = (cal.days_off || []).filter((x) => x.date !== offDate)
    setCal({
      ...cal,
      days_off: [...next, { date: offDate, available_hours: parseFloat(offHrs) || 0, reason: offReason.trim() }],
    })
    setOffDate('')
    setOffReason('')
    setSavedOk(false)
  }

  return (
    <div className="flex flex-col h-full">
      {/* Studio Top Bar */}
      <div className="h-12 px-5 md:px-6 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <Sparkles size={15} className="text-[var(--accent-text)]" />
          <span className="text-sm font-semibold tracking-tight">{t('planningProfile')} · Studio</span>
          <Badge tone="neutral">Private</Badge>
        </div>
        <div className="flex items-center gap-2">
          {savedOk && <Badge tone="success">✓ Saved &amp; synced with APS</Badge>}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !isDirty}
            className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Check size={13} />
            <span>{saving ? 'Saving…' : 'Apply & Recalculate'}</span>
            <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5 hidden sm:inline-flex">↵</Kbd>
          </button>
        </div>
      </div>

      {/* Main 2-Column Visual Planning Studio */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-7">
        <div className="max-w-[1360px] mx-auto grid xl:grid-cols-[1fr_420px] gap-6 items-start">
          {/* ================= LEFT: CAPACITY SCULPTOR & GUARDRAILS ================= */}
          <div className="space-y-5 min-w-0">
            {/* 01 · Rhythm Presets */}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="ui-section-label">01 · Weekly Rhythm Presets (1-Click)</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">Click any preset or sculpt individual days below</span>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {PRESETS.map((pr) => {
                  const active = DAYS.every((d) => (cal.weekly_hours[d.key] || 0) === pr.hours[d.key])
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => {
                        setCal({ ...cal, weekly_hours: { ...pr.hours }, wip_limit: pr.wip, safety_buffer_pct: pr.buf })
                        setSavedOk(false)
                      }}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                          : 'bg-[var(--bg-sidebar)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className={`text-xs font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
                        {pr.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">{pr.sub}</div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 02 · Interactive Weekly Capacity Bar Sculptor */}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div className="ui-section-label">02 · Sculpt Your Real Week (Mon–Sun)</div>
                  <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                    Click a bar column to set hours or use + / − to fine-tune each day.
                  </p>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-bold font-mono tracking-tight text-[var(--accent-text)]">
                    {newWk.toFixed(1)}h
                  </span>
                  <span className="text-xs text-[var(--text-tertiary)]">/ week</span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-2 sm:gap-3 pt-1">
                {DAYS.map((d) => {
                  const hrs = Number(cal.weekly_hours[d.key]) || 0
                  const pctH = Math.max(8, Math.round((hrs / maxDayHrs) * 100))
                  const isPeak = hrs > 0 && d.key === peakDay
                  return (
                    <div key={d.key} className="flex flex-col items-center gap-2">
                      <span
                        className={`text-[11px] font-mono font-semibold ${
                          isPeak ? 'text-[var(--accent-text)]' : hrs > 0 ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'
                        }`}
                      >
                        {hrs > 0 ? `${hrs.toFixed(1)}h` : 'Rest'}
                      </span>

                      {/* Clickable Vertical Sculpting Slot */}
                      <div
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect()
                          const ratio = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height))
                          setDayHours(d.key, ratio * Math.max(5, maxDayHrs))
                        }}
                        title="Click to sculpt hours"
                        className="w-full h-36 rounded-xl bg-[var(--bg-app)] border border-[var(--border-default)] hover:border-[var(--border-strong)] p-1 flex items-end cursor-pointer transition-colors"
                      >
                        <div
                          className={`w-full rounded-lg transition-all duration-150 flex justify-center pt-1.5 ${
                            isPeak
                              ? 'bg-[var(--accent)]'
                              : hrs > 0
                                ? 'bg-[var(--accent-soft)] border border-[var(--accent)]'
                                : 'bg-[var(--bg-subtle)]'
                          }`}
                          style={{ height: `${hrs === 0 ? 12 : pctH}%` }}
                        >
                          {hrs > 0 && (
                            <span
                              className={`w-6 h-1 rounded-full ${isPeak ? 'bg-white/75' : 'bg-[var(--accent-text)]/70'}`}
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDayHours(d.key, hrs - 0.5)}
                          className="w-5 h-5 rounded bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11px] font-mono text-[var(--text-secondary)]"
                        >
                          −
                        </button>
                        <span className="text-[11px] font-medium text-[var(--text-secondary)] w-7 text-center">{d.label}</span>
                        <button
                          type="button"
                          onClick={() => setDayHours(d.key, hrs + 0.5)}
                          className="w-5 h-5 rounded bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11px] font-mono text-[var(--text-secondary)]"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 03 · WIP Limit + 04 · Safety Buffer & Days Off */}
            <div className="grid md:grid-cols-2 gap-5">
              {/* WIP Limit */}
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="ui-section-label">03 · WIP Limit (Parallel Focus)</span>
                  <Badge tone="purple">Sweet spot: {prof.optimal_wip}</Badge>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { n: 1, lbl: '1', sub: 'Laser' },
                    { n: 2, lbl: '2 ★', sub: '1.4× fast' },
                    { n: 3, lbl: '3', sub: 'Avg' },
                    { n: 4, lbl: '4+', sub: '0.6×' },
                  ].map((opt) => {
                    const active = cal.wip_limit === opt.n || (opt.n === 4 && cal.wip_limit >= 4)
                    return (
                      <button
                        key={opt.n}
                        type="button"
                        onClick={() => {
                          setCal({ ...cal, wip_limit: opt.n })
                          setSavedOk(false)
                        }}
                        className={`p-2.5 rounded-xl border text-center transition-all ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                            : 'bg-[var(--bg-sidebar)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className={`text-sm font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
                          {opt.lbl}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">{opt.sub}</div>
                      </button>
                    )
                  })}
                </div>
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  Limiting parallel topics prevents context-switching and keeps Today&apos;s Focus calm.
                </p>
              </div>

              {/* Safety Buffer & Days Off */}
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="ui-section-label">04 · Safety Buffer &amp; Days Off</span>
                  <Badge tone="accent">{cal.safety_buffer_pct}%</Badge>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={5}
                  value={cal.safety_buffer_pct}
                  onChange={(e) => {
                    setCal({ ...cal, safety_buffer_pct: Number(e.target.value) })
                    setSavedOk(false)
                  }}
                  className="w-full"
                />

                {/* Inline Add Day Off */}
                <div className="grid grid-cols-[1fr_56px_1fr_auto] gap-1.5 pt-1">
                  <input
                    type="date"
                    value={offDate}
                    onChange={(e) => setOffDate(e.target.value)}
                    className="h-8 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-app)] text-[11px]"
                  />
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="12"
                    value={offHrs}
                    onChange={(e) => setOffHrs(e.target.value)}
                    placeholder="0h"
                    className="h-8 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-app)] text-[11px] font-mono"
                  />
                  <input
                    value={offReason}
                    onChange={(e) => setOffReason(e.target.value)}
                    placeholder="Exam / trip"
                    className="h-8 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-app)] text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={addDayOff}
                    className="h-8 px-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] hover:opacity-90"
                  >
                    <Plus size={13} />
                  </button>
                </div>

                {(cal.days_off || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {cal.days_off.map((d) => (
                      <span
                        key={d.date}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--warning-soft)] border border-[var(--warning)]/50 text-[var(--warning)] text-[11px] font-medium"
                      >
                        <span className="font-mono">{d.date}</span> ({d.available_hours}h){d.reason ? ` · ${d.reason}` : ''}
                        <button
                          type="button"
                          onClick={() => {
                            setCal({ ...cal, days_off: cal.days_off.filter((x) => x.date !== d.date) })
                            setSavedOk(false)
                          }}
                          className="font-bold hover:opacity-75"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ================= RIGHT: LIVE WHAT-IF FORECAST & PERSONAL PACE ================= */}
          <div className="space-y-5">
            {/* Live What-If Forecast Card */}
            <div className="rounded-2xl border border-[var(--accent)]/70 bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="ui-section-label !text-[var(--accent-text)]">Live What-If Forecast</span>
                <Badge tone={newWk >= beforeWk ? 'success' : 'warning'}>
                  {newWk === beforeWk ? 'Unchanged' : newWk > beforeWk ? `+${(newWk - beforeWk).toFixed(1)}h / wk` : `${(newWk - beforeWk).toFixed(1)}h / wk`}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-default)] space-y-1">
                  <div className="text-[10.5px] font-mono text-[var(--text-tertiary)]">SAVED ({beforeWk.toFixed(1)}h/wk)</div>
                  <div className="text-lg font-bold font-mono text-[var(--text-secondary)]">~{beforeWks} wks</div>
                  <div className="text-[11px] text-[var(--text-tertiary)]">for {pagesInput} pages</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--success-soft)] border border-[var(--success)]/60 space-y-1">
                  <div className="text-[10.5px] font-mono text-[var(--success)]">NEW PLAN ({newWk.toFixed(1)}h/wk)</div>
                  <div className="text-lg font-bold font-mono text-[var(--text-primary)]">~{newWks} wks</div>
                  <div className="text-[11px] text-[var(--success)]">WIP {cal.wip_limit} · Buf {cal.safety_buffer_pct}%</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !isDirty}
                className="w-full h-9 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-xs font-semibold transition-colors"
              >
                {saving ? 'Applying…' : isDirty ? 'Apply Plan & Recalculate All Tracks' : 'Plan Up to Date'}
              </button>
            </div>

            {/* Auto-Calibrated Personal Pace + Book Estimator */}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="ui-section-label">Auto-Calibrated Pace</span>
                <Badge tone="accent">{prof.pace_factor}× Real Speed</Badge>
              </div>
              <div className="space-y-2.5">
                {prof.unit_speeds.map((u) => {
                  const Icon = u.unit === 'pages' ? BookOpen : u.unit === 'lectures' ? Monitor : u.unit === 'problems' ? ListChecks : Clock
                  return (
                    <div key={u.unit} className="p-2.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-default)] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon size={14} className="text-[var(--accent-text)] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{u.label}</div>
                          <div className="text-[10.5px] text-[var(--text-tertiary)]">{u.sample_count} completed</div>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[var(--accent-text)] shrink-0">{u.speed_value}</span>
                    </div>
                  )
                })}
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Target size={13} className="text-[var(--accent-text)]" />
                  <input
                    type="number"
                    value={pagesInput}
                    onChange={(e) => setPagesInput(Number(e.target.value) || 0)}
                    className="w-16 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] font-mono text-xs text-[var(--text-primary)]"
                  />
                  pages
                </span>
                <span className="font-mono font-semibold text-[var(--success)]">
                  → {estHours}h (~{newWks} wks)
                </span>
              </div>
            </div>

            {/* 14-Day Steady Pace Heatmap */}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="ui-section-label">14-Day Steady Pace Heatmap</span>
                <Badge tone="success">
                  <Flame size={11} className="mr-1" /> {prof.steady_pace_pct}%
                </Badge>
              </div>
              <div className="grid grid-cols-7 gap-2">
                {prof.rhythm_14_days.map((v, i) => {
                  const bg =
                    v === 0
                      ? 'var(--bg-subtle)'
                      : v < 50
                        ? 'var(--warning)'
                        : 'var(--success)'
                  const op = v === 0 ? 1 : Math.max(0.35, Math.min(1, v / 100))
                  return (
                    <div
                      key={i}
                      title={`Day ${i + 1}: ${v}%`}
                      className="aspect-square rounded-md border border-[var(--border-default)]/50"
                      style={{ background: bg, opacity: op }}
                    />
                  )
                })}
              </div>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                Consistent daily hits beat cramming — APS protects your streak across busy days.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
