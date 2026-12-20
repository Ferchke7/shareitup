import React, { useEffect, useState } from 'react'
import { Plus, Terminal } from 'lucide-react'
import { api, CalendarSettings, ScheduleResult, Track } from '../lib/api'
import { Locale, useI18n } from '../i18n'
import {
  fmtUnitNum,
  formatDateShort,
  formatDurationHuman,
  formatHoursChip,
  formatUnitSliceHuman,
  unitShort,
} from '../lib/apsHuman'

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const DAY_LABELS: Record<string, Record<Locale, string>> = {
  mon: { ko: '월', en: 'Mon', ru: 'Пн' },
  tue: { ko: '화', en: 'Tue', ru: 'Вт' },
  wed: { ko: '수', en: 'Wed', ru: 'Ср' },
  thu: { ko: '목', en: 'Thu', ru: 'Чт' },
  fri: { ko: '금', en: 'Fri', ru: 'Пт' },
  sat: { ko: '토', en: 'Sat', ru: 'Сб' },
  sun: { ko: '일', en: 'Sun', ru: 'Вс' },
}

export interface GoalsAndRhythmPageProps {
  tracks: Track[]
  onOpenTrack: (trackId: string) => void
  onOpenNewPlanModal: () => void
  onCalendarUpdated?: () => void
}

export function GoalsAndRhythmPage({
  tracks,
  onOpenTrack,
  onOpenNewPlanModal,
  onCalendarUpdated,
}: GoalsAndRhythmPageProps) {
  const { t, locale } = useI18n()
  const [calendar, setCalendar] = useState<CalendarSettings | null>(null)
  const [schedMap, setSchedMap] = useState<Record<string, ScheduleResult>>({})
  const [savingDay, setSavingDay] = useState(false)

  const reloadSchedules = async (calOverride?: CalendarSettings) => {
    const [cal, ...pairs] = await Promise.all([
      calOverride ? Promise.resolve(calOverride) : api.calendar().catch(() => null),
      ...tracks.slice(0, 12).map((tr) =>
        api
          .schedule(tr.id)
          .then((s) => [tr.id, s] as const)
          .catch(() => null),
      ),
    ])
    if (cal) setCalendar(cal)
    const next: Record<string, ScheduleResult> = {}
    for (const p of pairs) {
      if (p) next[p[0]] = p[1]
    }
    setSchedMap(next)
  }

  useEffect(() => {
    void reloadSchedules()
  }, [tracks])

  const weeklyTotal = calendar
    ? Math.round(DAY_KEYS.reduce((s, k) => s + (Number(calendar.weekly_hours[k]) || 0), 0) * 10) / 10
    : 10.5

  const adjustDayHours = async (dayKey: string, deltaOrReset: 'cycle' | 'plus' | 'minus') => {
    if (!calendar || savingDay) return
    const cur = Number(calendar.weekly_hours[dayKey]) || 0
    let nextVal = cur
    if (deltaOrReset === 'plus') {
      nextVal = Math.min(8, Math.round((cur + 0.5) * 2) / 2)
    } else if (deltaOrReset === 'minus') {
      nextVal = Math.max(0, Math.round((cur - 0.5) * 2) / 2)
    } else {
      // Tactile 1-click cycle: 0 -> 1.5 -> 2.0 -> 3.0 -> 0 (off)
      nextVal = cur >= 3.5 ? 0 : Math.round((cur + 0.5) * 2) / 2
    }
    const optimistic: CalendarSettings = {
      ...calendar,
      weekly_hours: { ...calendar.weekly_hours, [dayKey]: nextVal },
    }
    setCalendar(optimistic)
    setSavingDay(true)
    try {
      const saved = await api.saveCalendar(optimistic)
      await reloadSchedules(saved)
      onCalendarUpdated?.()
    } finally {
      setSavingDay(false)
    }
  }

  const maxDayHrs = calendar
    ? Math.max(3.5, ...DAY_KEYS.map((k) => Number(calendar.weekly_hours[k]) || 0))
    : 4

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 lg:px-14 py-6 sm:py-10">
      <div className="max-w-[1060px] mx-auto space-y-7">
        {/* Header (matches Figma 7:68) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[13px] text-[var(--text-tertiary)]">
              {t('goalsPageEyebrow')} {formatHoursChip(weeklyTotal, locale)} {t('perWeek')}
            </div>
            <h1 className="text-[26px] sm:text-[28px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
              {t('goalsPageTitle')}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <a
              href="https://github.com/Ferchke7/ShareItUp-Native/releases"
              target="_blank"
              rel="noreferrer"
              className="h-10 px-3.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5 text-[var(--text-primary)]"
            >
              <Terminal size={13} className="text-[var(--accent-text)]" />
              <span>{t('nativeAppsBtn')}</span>
            </a>
            <button
              type="button"
              onClick={onOpenNewPlanModal}
              className="h-10 px-4 rounded-[10px] ui-btn-primary text-white text-[13px] font-semibold inline-flex items-center gap-1.5"
            >
              <Plus size={15} />
              <span>{t('addBookOrGoalBtn').replace(/^\+\s*/, '')}</span>
            </button>
          </div>
        </div>

        {/* Active Books, Courses & Goals Grid (matches Figma 7:74) */}
        {tracks.length === 0 ? (
          <div className="rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-8 text-center space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">{t('noTracksYet')}</p>
            <button
              type="button"
              onClick={onOpenNewPlanModal}
              className="h-10 px-5 rounded-[10px] ui-btn-primary text-white text-sm font-semibold"
            >
              {t('addBookOrGoalBtn')}
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {tracks.map((tr) => {
              const sc = schedMap[tr.id]
              const uLbl = unitShort(tr.planning_unit, locale)
              const topFocus = sc?.todays_focus?.[0]
              const nextItem = sc?.items?.find((i) => i.my_percent < 100)
              const overloaded = Boolean(sc?.is_overloaded)
              const finishIso = sc?.projected_finish || tr.due_date
              const categoryBadge =
                tr.kind === 'tasks'
                  ? t('tasks').toUpperCase()
                  : tr.kind === 'together'
                    ? t('together').toUpperCase()
                    : `${t('unitBadge').toUpperCase()} · ${uLbl.toUpperCase()}`

              return (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => onOpenTrack(tr.id)}
                  className="ui-card-interactive p-5 text-left flex flex-col justify-between gap-3.5 rounded-[16px]"
                >
                  <div className="space-y-2.5 w-full">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-[11px] font-medium">
                        {categoryBadge}
                      </span>
                      <span className="font-mono text-xs text-[var(--text-tertiary)]">
                        {tr.my_progress}%
                      </span>
                    </div>

                    <div className="text-[17.5px] font-bold text-[var(--text-primary)] leading-snug line-clamp-2">
                      {tr.title}
                    </div>

                    <div className="font-mono text-[12.5px] text-[var(--text-secondary)]">
                      {sc && sc.total_units
                        ? `${fmtUnitNum(sc.completed_units)} / ${fmtUnitNum(sc.total_units)} ${uLbl} · ${tr.my_progress}%`
                        : `${tr.item_count} ${t('items').toLowerCase()} · ${tr.my_progress}%`}
                    </div>

                    <div className="h-2 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(tr.my_progress > 0 ? 5 : 0, tr.my_progress)}%`,
                          background:
                            tr.my_progress >= 100
                              ? 'var(--success)'
                              : overloaded
                                ? 'var(--warning)'
                                : 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1 w-full">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                      {topFocus
                        ? `${t('navToday3')}: ${topFocus.title} (${
                            tr.planning_unit === 'hours'
                              ? formatDurationHuman(topFocus.hours_today, locale)
                              : formatUnitSliceHuman(
                                  topFocus.book_from_unit || 1,
                                  topFocus.book_target_unit || 1,
                                  tr.planning_unit,
                                  locale,
                                )
                          })`
                        : nextItem
                          ? `${t('statusNext')}: ${nextItem.title}`
                          : t('done100')}
                    </div>

                    <div>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${
                          overloaded
                            ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                            : 'bg-[var(--success-soft)] text-[var(--success)]'
                        }`}
                      >
                        {overloaded
                          ? `${t('finishesOn')} ${formatDateShort(finishIso, locale)}`
                          : `✓ ${formatDateShort(finishIso, locale)}`}
                      </span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {/* Interactive 7-Day Free Time Bar Editor Card (matches Figma 7:105) */}
        <div className="rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-5 sm:p-6 space-y-5 shadow-[var(--shadow-card)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-[17.5px] font-bold text-[var(--text-primary)]">
                {t('freeTimeCardTitle')}
              </h2>
              <p className="text-[12.5px] text-[var(--text-secondary)]">
                {t('freeTimeCardDesc')}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-xs font-semibold self-start sm:self-auto shrink-0">
              {t('totalPerWeekBadge')} {formatHoursChip(weeklyTotal, locale)} {t('perWeek')}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-2 sm:gap-3">
            {DAY_KEYS.map((key) => {
              const hrs = calendar ? Number(calendar.weekly_hours[key]) || 0 : 1.5
              const barPct = hrs <= 0 ? 12 : Math.max(22, Math.round((hrs / maxDayHrs) * 100))
              return (
                <div
                  key={key}
                  onClick={() => adjustDayHours(key, 'cycle')}
                  className="rounded-[14px] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-subtle)] border border-transparent hover:border-[var(--border-strong)] p-2.5 sm:p-3.5 flex flex-col items-center justify-end gap-2 cursor-pointer transition-all select-none min-h-[148px]"
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className={`w-8 sm:w-11 rounded-[8px] transition-all duration-200 ${
                        hrs > 0 ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                      }`}
                      style={{ height: `${barPct}%`, minHeight: hrs > 0 ? '26px' : '8px' }}
                    />
                  </div>
                  <span
                    className={`font-mono text-[11px] sm:text-xs font-medium ${
                      hrs > 0 ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
                    }`}
                  >
                    {hrs > 0 ? formatHoursChip(hrs, locale) : t('restDay')}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => adjustDayHours(key, 'minus')}
                      className="w-5 h-5 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center"
                    >
                      −
                    </button>
                    <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">
                      {DAY_LABELS[key][locale]}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustDayHours(key, 'plus')}
                      className="w-5 h-5 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center"
                    >
                      +
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
