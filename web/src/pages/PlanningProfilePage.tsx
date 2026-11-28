import React, { useEffect, useState } from 'react'
import { BookOpen, Monitor, ListChecks, Clock, Target } from 'lucide-react'
import { api, PlanningProfile } from '../lib/api'
import { useI18n } from '../i18n'
import { Badge, ProgressBar } from '../components/UI'

export function PlanningProfilePage() {
  const { t } = useI18n()
  const [prof, setProf] = useState<PlanningProfile | null>(null)
  const [pagesInput, setPagesInput] = useState(450)

  useEffect(() => {
    api.profile().then(setProf)
  }, [])

  if (!prof) return <div className="p-8 text-sm text-[var(--text-tertiary)]">Loading…</div>

  const pageSpeed = prof.unit_speeds.find((u) => u.unit === 'pages')?.units_per_hour || 14
  const estHours = Math.round((pagesInput / pageSpeed) * 10) / 10

  return (
    <div className="flex flex-col h-full">
      <div className="h-[52px] px-6 border-b border-[var(--border-default)] flex items-center justify-between shrink-0">
        <span className="text-sm font-medium">{t('planningProfile')}</span>
        <Badge tone="neutral">Private to you</Badge>
      </div>
      <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">{t('planningProfile')}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Auto-calibrated from your completed items. Used to predict realistic deadlines whenever you start a new track.
          </p>
        </div>

        {/* Row 1: 3 illustrated cards */}
        <div className="grid md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">{t('steadyPace')}</span>
              <Badge tone="success">Healthy rhythm</Badge>
            </div>
            <div className="text-3xl font-bold text-[var(--success)]">{prof.steady_pace_pct}%</div>
            <div className="flex items-end gap-1.5 h-12 pt-2 border-b border-[var(--border-default)]">
              {prof.rhythm_14_days.map((v, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-t"
                  style={{
                    height: `${Math.max(10, v)}%`,
                    background: v === 0 ? 'var(--bg-hover)' : v < 60 ? 'var(--warning)' : 'var(--success)',
                  }}
                />
              ))}
            </div>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              Last 14 days · Over-studying one day doesn’t hide skipped days.
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">{t('yourPace')}</span>
              <Badge tone="accent">Auto-applied</Badge>
            </div>
            <div className="text-3xl font-bold text-[var(--accent)]">{prof.pace_factor}×</div>
            <div className="space-y-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="w-14 text-[var(--text-tertiary)]">Guessed</span>
                <ProgressBar percent={80} color="var(--border-strong)" height={8} />
              </div>
              <div className="flex items-center gap-2">
                <span className="w-14 text-[var(--text-tertiary)]">Actual</span>
                <ProgressBar percent={Math.min(100, Math.round(80 / Math.max(0.5, prof.pace_factor)))} height={8} />
              </div>
            </div>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              Forecasts adjust automatically so deadlines stay realistic.
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">{t('wipLimit')}</span>
              <Badge tone="purple">Sweet spot</Badge>
            </div>
            <div className="text-3xl font-bold text-[var(--purple)]">{prof.optimal_wip} items</div>
            <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="p-2 rounded-md bg-[var(--purple-soft)] border border-[var(--purple)] text-[var(--purple)] font-semibold">
                1–2 items<br />1.4× faster
              </div>
              <div className="p-2 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                3 items<br />1.0× avg
              </div>
              <div className="p-2 rounded-md bg-[var(--bg-subtle)] text-[var(--text-tertiary)]">
                4+ items<br />0.6× slower
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Speed by unit + Weekly rhythm */}
        <div className="grid lg:grid-cols-[1fr_380px] gap-6">
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <h2 className="font-semibold text-base">{t('speedByUnit')}</h2>
            <div className="space-y-2.5">
              {prof.unit_speeds.map((u) => {
                const Icon = u.unit === 'pages' ? BookOpen : u.unit === 'lectures' ? Monitor : u.unit === 'problems' ? ListChecks : Clock
                return (
                  <div key={u.unit} className="p-3 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-default)] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-center text-[var(--accent)]">
                        <Icon size={16} />
                      </div>
                      <div>
                        <div className="text-sm font-medium flex items-center gap-2">
                          {u.label} <Badge>{u.unit}</Badge>
                        </div>
                        <div className="text-xs text-[var(--text-tertiary)]">Based on {u.sample_count} completed items</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[var(--accent)]">{u.speed_value}</span>
                  </div>
                )
              })}
            </div>
            <div className="p-3.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)] flex flex-wrap items-center gap-3 text-xs font-medium text-[var(--accent)]">
              <Target size={16} />
              <span>Preview on a new book:</span>
              <input
                type="number"
                value={pagesInput}
                onChange={(e) => setPagesInput(Number(e.target.value) || 0)}
                className="w-20 px-2 py-1 rounded bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)]"
              />
              <span>pages → ~{estHours} hours at your real pace</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <h2 className="font-semibold text-base">{t('weeklyRhythm')}</h2>
            <p className="text-xs text-[var(--text-secondary)]">Planned hours (outline) vs. actually completed (filled).</p>
            <div className="flex items-end justify-between gap-2 h-44 pt-4">
              {prof.weekly_rhythm.map((d) => {
                const maxH = Math.max(12, d.planned * 32)
                const actH = Math.round(d.actual * 32)
                const col = d.hit_pct < 60 ? 'var(--warning)' : d.hit_pct >= 95 ? 'var(--success)' : 'var(--accent)'
                return (
                  <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5">
                    <span className="text-[11px] text-[var(--text-tertiary)]">{d.planned > 0 ? `${d.hit_pct}%` : 'Rest'}</span>
                    <div
                      className="w-full max-w-[36px] rounded-md bg-[var(--bg-subtle)] border border-[var(--border-strong)] overflow-hidden flex items-end"
                      style={{ height: maxH }}
                    >
                      {actH > 0 && <div className="w-full rounded-t" style={{ height: Math.min(maxH, actH), background: col }} />}
                    </div>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">{d.day}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
