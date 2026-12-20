import React, { useEffect, useMemo, useState } from 'react'
import { Check, Play, Plus } from 'lucide-react'
import { api, CalendarSettings, ProgressChange, ScheduleResult, Track } from '../lib/api'
import { useI18n } from '../i18n'
import {
  fmtUnitNum,
  formatDurationHuman,
  formatUnitSliceHuman,
  toLocalIsoDate,
  unitShort,
} from '../lib/apsHuman'

export interface TodayCockpitPageProps {
  tracks: Track[]
  selectedFilterTrackId: string
  onSelectFilter: (trackId: string) => void
  activity: ProgressChange[]
  onOpenTrackPlan: (trackId: string) => void
  onOpenChapterFocusNote: (opts: {
    trackId: string
    itemId: string
    itemTitle: string
    groupName?: string
    unitSize?: number
    bookStartUnit?: number
    bookEndUnit?: number
    todayTargetUnit?: number
    planningUnit?: string
  }) => void
  onOpenNewPlanModal: () => void
  onProgressSaved: () => void
}

interface EnrichedFocusStep {
  track: Track
  sched: ScheduleResult
  focus: ScheduleResult['todays_focus'][number]
}

export function TodayCockpitPage({
  tracks,
  selectedFilterTrackId,
  onSelectFilter,
  activity,
  onOpenTrackPlan,
  onOpenChapterFocusNote,
  onOpenNewPlanModal,
  onProgressSaved,
}: TodayCockpitPageProps) {
  const { t, locale } = useI18n()
  const [schedMap, setSchedMap] = useState<Record<string, ScheduleResult>>({})
  const [calendar, setCalendar] = useState<CalendarSettings | null>(null)
  const [loading, setLoading] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [customUnitInput, setCustomUnitInput] = useState('')

  useEffect(() => {
    let cancelled = false
    if (tracks.length === 0) {
      setSchedMap({})
      return
    }
    setLoading(true)
    Promise.all([
      api.calendar().catch(() => null),
      ...tracks.slice(0, 10).map((tr) =>
        api
          .schedule(tr.id)
          .then((s) => [tr.id, s] as const)
          .catch(() => null),
      ),
    ])
      .then(([cal, ...pairs]) => {
        if (cancelled) return
        if (cal) setCalendar(cal)
        const next: Record<string, ScheduleResult> = {}
        for (const p of pairs) {
          if (p) next[p[0]] = p[1]
        }
        setSchedMap(next)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [tracks])

  const dateLocale = locale === 'ko' ? 'ko-KR' : locale === 'ru' ? 'ru-RU' : 'en-US'
  const todayFormatted = useMemo(() => {
    const raw = new Date().toLocaleDateString(dateLocale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    })
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  }, [dateLocale])

  const todayAvailableHours = useMemo(() => {
    const firstSched = Object.values(schedMap)[0]
    if (firstSched) return firstSched.today_available
    if (!calendar) return 2
    const keys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
    return calendar.weekly_hours[keys[new Date().getDay()]] ?? 2
  }, [schedMap, calendar])

  const visibleTracks = useMemo(() => {
    if (!selectedFilterTrackId) return tracks
    return tracks.filter((tr) => tr.id === selectedFilterTrackId)
  }, [tracks, selectedFilterTrackId])

  // Build unified queue of actionable focus slices across visible tracks
  const focusQueue: EnrichedFocusStep[] = useMemo(() => {
    const list: EnrichedFocusStep[] = []
    for (const tr of visibleTracks) {
      const sc = schedMap[tr.id]
      if (!sc) continue
      if (sc.todays_focus && sc.todays_focus.length > 0) {
        for (const f of sc.todays_focus) {
          list.push({ track: tr, sched: sc, focus: f })
        }
      } else {
        // Fallback on rest days: preview the next uncompleted chapter so user can still read ahead calmly
        const nextItem = sc.items.find((it) => it.my_percent < 100)
        if (nextItem) {
          const us = nextItem.unit_size || nextItem.norm_hours || 20
          const bEnd = nextItem.book_end_unit || us
          const bStart = nextItem.book_start_unit || Math.max(1, bEnd - us + 1)
          const bOffset = bEnd - us
          const doneU = (us * nextItem.my_percent) / 100
          const stepU = Math.min(bEnd, Math.max(bStart, Math.round(bOffset + doneU + Math.min(us - doneU, us * 0.5))))
          const targetPct = Math.min(100, Math.max(nextItem.my_percent + 20, Math.round(((stepU - bOffset) / us) * 100)))
          list.push({
            track: tr,
            sched: sc,
            focus: {
              item_id: nextItem.item_id,
              title: nextItem.title,
              group_name: nextItem.group_name,
              chapter_index: nextItem.chapter_index,
              total_chapters: nextItem.total_chapters || sc.items.length,
              from_percent: nextItem.my_percent,
              target_percent: targetPct,
              from_unit: doneU,
              target_unit: stepU - bOffset,
              book_from_unit: Math.min(bEnd, Math.max(bStart, Math.floor(bOffset + doneU) + 1)),
              book_target_unit: stepU,
              book_end_unit: bEnd,
              unit_size: us,
              unit_name: tr.planning_unit,
              hours_today: Math.min(1.5, nextItem.remaining_hours || 1.0),
              is_critical: nextItem.is_critical,
            },
          })
        }
      }
    }
    return list
  }, [visibleTracks, schedMap])

  const hero = focusQueue[0] || null

  // Today's completed items from activity log (local date, only fully completed items not still active in focusQueue)
  const todayIsoPrefix = toLocalIsoDate()
  const activeFocusIds = useMemo(() => new Set(focusQueue.map((q) => q.focus.item_id)), [focusQueue])
  const completedToday = useMemo(() => {
    const seen = new Set<string>()
    return activity.filter((a) => {
      if (!a.created_at) return false
      const actLocalIso = toLocalIsoDate(new Date(a.created_at))
      if (actLocalIso !== todayIsoPrefix) return false
      if (selectedFilterTrackId && a.track_id !== selectedFilterTrackId) return false
      if (activeFocusIds.has(a.item_id)) return false
      if (seen.has(a.item_id)) return false
      seen.add(a.item_id)
      return a.to_percent >= 100 || a.to_percent > a.from_percent
    })
  }, [activity, todayIsoPrefix, selectedFilterTrackId, activeFocusIds])

  const shownCompleted = useMemo(() => completedToday.slice(0, 2), [completedToday])
  const shownFocus = useMemo(() => focusQueue.slice(0, 4), [focusQueue])

  const handleCompleteHero = async (overridePercent?: number, unitReached?: number) => {
    if (!hero || completing) return
    setCompleting(true)
    try {
      const pct = overridePercent !== undefined ? overridePercent : hero.focus.target_percent
      const uLbl = unitShort(hero.track.planning_unit, locale)
      await api.updateProgress(hero.track.id, hero.focus.item_id, {
        percent: Math.max(0, Math.min(100, pct)),
        actual_hours: hero.focus.hours_today || 0.5,
        comment:
          unitReached !== undefined
            ? `${unitReached} ${uLbl} (${pct}%)`
            : `APS daily slice → ${pct}%`,
      })
      setAdjustOpen(false)
      const fresh = await api.schedule(hero.track.id).catch(() => null)
      if (fresh) {
        setSchedMap((prev) => ({ ...prev, [hero.track.id]: fresh }))
      }
      onProgressSaved()
    } finally {
      setCompleting(false)
    }
  }

  const totalQueueHours = useMemo(() => {
    const doneHrs = shownCompleted.reduce((s, a) => s + (a.actual_hours || 0.25), 0)
    const remHrs = shownFocus.reduce((s, q) => s + (q.focus.hours_today || 0.5), 0)
    return Math.round((doneHrs + remHrs) * 10) / 10
  }, [shownCompleted, shownFocus])

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-11">
      <div className="max-w-[780px] mx-auto space-y-6">
        {/* 1. Today Header + Goal Filter Pills (matches Figma 5:69 & 8:10) */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-[13px] text-[var(--text-tertiary)]">
              {todayFormatted}
              {'  ·  '}
              {todayAvailableHours > 0
                ? `${t('freeTodayLabel')} ${formatDurationHuman(todayAvailableHours, locale)}`
                : t('dayOffHours')}
            </div>
            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[var(--text-primary)] leading-none">
              {t('navToday3')}
            </h1>
          </div>

          {tracks.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => onSelectFilter('')}
                className={`px-3 py-1 rounded-full text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  !selectedFilterTrackId
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('allGoalsFilter')}
                {todayAvailableHours > 0 ? ` · ${formatDurationHuman(todayAvailableHours, locale)}` : ''}
              </button>
              {tracks.slice(0, 4).map((tr) => {
                const active = selectedFilterTrackId === tr.id
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => onSelectFilter(active ? '' : tr.id)}
                    className={`px-3 py-1 rounded-full text-[11.5px] font-medium whitespace-nowrap transition-colors max-w-[160px] truncate ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tr.title}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* 2. Hero Today Focus Card (matches Figma 5:80, 8:10, 9:10) */}
        {tracks.length === 0 ? (
          <div className="rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-7 sm:p-8 text-center space-y-4 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">{t('noTracksYet')}</h2>
            <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
              {t('studioSubtitle')}
            </p>
            <button
              type="button"
              onClick={onOpenNewPlanModal}
              className="h-10 px-5 rounded-[10px] ui-btn-primary text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus size={16} />
              <span>{t('newBookOrGoalBtn').replace(/^\+\s*/, '')}</span>
            </button>
          </div>
        ) : hero ? (() => {
          const f = hero.focus
          const planUnit = hero.track.planning_unit || 'pages'
          const uShort = unitShort(planUnit, locale)
          const chapSize = Math.max(1, f.unit_size || 20)
          const bEnd = f.book_end_unit && f.book_end_unit > 0 ? f.book_end_unit : chapSize
          const bOffset = Math.max(0, bEnd - chapSize)
          const bFrom = f.book_from_unit && f.book_from_unit > 0 ? f.book_from_unit : Math.floor(bOffset + (chapSize * f.from_percent) / 100) + 1
          const bTarget = f.book_target_unit && f.book_target_unit > 0 ? f.book_target_unit : Math.max(bFrom, Math.round(bOffset + (chapSize * f.target_percent) / 100))
          const deltaUnits = Math.max(1, Math.round(bTarget - bFrom + 1))
          const leftoverUnits = Math.max(0, Math.round(bEnd - bTarget))

          // 3-zone proportions across total book or current chapter (guaranteed to sum to 100% with non-zero visibility)
          const totalRefUnits = Math.max(bEnd, hero.sched.total_units || bEnd)
          const alreadyReadUnits = Math.max(0, bFrom - 1)
          const hasZone1 = alreadyReadUnits > 0
          const hasZone3 = bTarget < totalRefUnits
          let zone2Pct = Math.max(12, Math.min(hasZone1 && hasZone3 ? 80 : 90, Math.round((deltaUnits / totalRefUnits) * 100)))
          let zone1Pct = hasZone1 ? Math.max(8, Math.round((alreadyReadUnits / totalRefUnits) * 100)) : 0
          let zone3Pct = hasZone3 ? Math.max(8, 100 - zone1Pct - zone2Pct) : 0
          if (hasZone3 && zone1Pct + zone2Pct + zone3Pct > 100) {
            zone1Pct = Math.max(8, 100 - zone2Pct - zone3Pct)
          } else if (!hasZone3 && hasZone1) {
            zone1Pct = Math.max(8, 100 - zone2Pct)
          } else if (!hasZone1 && !hasZone3) {
            zone2Pct = 100
          }

          const sliceRangeStr =
            planUnit === 'hours'
              ? formatDurationHuman(f.hours_today, locale)
              : formatUnitSliceHuman(bFrom, bTarget, planUnit, locale)
          const verb = planUnit === 'pages' ? t('readSliceVerb') : t('solveSliceVerb')
          const chapBadge = f.chapter_index
            ? `${hero.track.title.slice(0, 18).toUpperCase()} · ${t('chapterBadgePrefix')} ${f.chapter_index} ${t('ofWord')} ${f.total_chapters || hero.sched.items.length}`
            : hero.track.title.toUpperCase()

          return (
            <div className="rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-5 sm:p-7 space-y-4 shadow-[var(--shadow-card)]">
              {/* Top Meta Row */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-[11px] font-medium">
                    {chapBadge}
                  </span>
                  {f.group_name && (
                    <span className="text-[12.5px] text-[var(--text-secondary)] truncate">
                      {f.group_name}
                    </span>
                  )}
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] font-mono text-[11.5px] font-medium shrink-0">
                  ~{formatDurationHuman(f.hours_today, locale)}
                </span>
              </div>

              {/* Concrete Human Headline */}
              <div className="space-y-1.5">
                <h2 className="text-[19px] sm:text-[21px] font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-snug">
                  {planUnit === 'hours' ? f.title : `${verb} ${sliceRangeStr}: ${f.title}`}
                </h2>
                {hero.track.description && (
                  <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
                    {hero.track.description}
                  </p>
                )}
              </div>

              {/* 3-Zone Visual Page Slice Progress Bar (matches Figma 5:90) */}
              <div className="rounded-[12px] bg-[var(--bg-sidebar)] border border-[var(--border-default)] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                  <span className="font-semibold text-[var(--accent-text)] text-[12.5px]">
                    {t('todayNormLabel')}{' '}
                    {planUnit === 'hours' ? sliceRangeStr : `${sliceRangeStr} (+${deltaUnits} ${uShort})`}
                  </span>
                  <span className="font-mono text-[11.5px] text-[var(--text-secondary)]">
                    {t('chapterWholeLabel')}{' '}
                    {planUnit === 'hours' ? formatDurationHuman(chapSize, locale) : `${fmtUnitNum(chapSize)} ${uShort}`}
                    {leftoverUnits > 0 && planUnit !== 'hours'
                      ? ` · ${leftoverUnits} ${uShort} ${t('remainingForNextLabel')}`
                      : ''}
                  </span>
                </div>

                <div className="h-2.5 w-full rounded-full flex gap-[3px] overflow-hidden">
                  {zone1Pct > 0 && (
                    <div
                      className="h-full rounded-full bg-[var(--success)] transition-all duration-300"
                      style={{ width: `${zone1Pct}%` }}
                    />
                  )}
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${zone2Pct}%` }}
                  />
                  {zone3Pct > 0 && (
                    <div
                      className="h-full rounded-full bg-[var(--border-strong)] transition-all duration-300"
                      style={{ width: `${zone3Pct}%` }}
                    />
                  )}
                </div>

                <div className="flex items-center gap-4 flex-wrap text-[11.5px]">
                  {alreadyReadUnits > 0 && (
                    <span className="text-[var(--success)]">
                      ■ {t('alreadyReadLegend')}
                      {planUnit === 'hours' ? '' : ` (${formatUnitSliceHuman(1, alreadyReadUnits, planUnit, locale)})`}
                    </span>
                  )}
                  <span className="text-[var(--accent-text)] font-medium">
                    ■ {t('todayPlannedLegend')} ({sliceRangeStr})
                  </span>
                  {bTarget < totalRefUnits && (
                    <span className="text-[var(--text-tertiary)]">
                      ■ {t('leftoverLegend')}
                      {planUnit === 'hours' ? '' : ` (${formatUnitSliceHuman(bTarget + 1, totalRefUnits, planUnit, locale)})`}
                    </span>
                  )}
                </div>
              </div>

              {/* Hero Actions Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-0.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChapterFocusNote({
                        trackId: hero.track.id,
                        itemId: f.item_id,
                        itemTitle: f.title,
                        groupName: f.group_name,
                        unitSize: chapSize,
                        bookStartUnit: bOffset + 1,
                        bookEndUnit: bEnd,
                        todayTargetUnit: bTarget,
                        planningUnit: planUnit,
                      })
                    }
                    className="h-10 px-4 rounded-[10px] ui-btn-primary text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <Play size={13} className="fill-current" />
                    <span>{t('startFocusWithNoteBtn').replace(/^▶\s*/, '')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={completing}
                    onClick={() => handleCompleteHero()}
                    className="h-10 px-4 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5"
                  >
                    <Check size={14} className="text-[var(--success)]" />
                    <span>
                      {t('markPageReadBtn').replace(/^✓\s*/, '')}{' '}
                      {planUnit === 'hours' ? `${f.target_percent}%` : `${Math.round(bTarget)} ${uShort}`}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCustomUnitInput(String(Math.round(bTarget)))
                    setAdjustOpen((v) => !v)
                  }}
                  className="text-[12.5px] font-medium text-[var(--accent-text)] hover:underline self-start sm:self-auto"
                >
                  {t('adjustPageLink')}
                </button>
              </div>

              {/* Inline Tactile Page Adjuster */}
              {adjustOpen && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const entered = Math.max(Math.round(bOffset), Math.min(Math.round(bEnd), Math.round(Number(customUnitInput) || bFrom)))
                    const nextPct = Math.max(0, Math.min(100, Math.round(((entered - bOffset) / chapSize) * 100)))
                    void handleCompleteHero(nextPct, entered)
                  }}
                  className="p-3 rounded-[12px] bg-[var(--bg-sidebar)] border border-[var(--accent)]/50 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--text-primary)]">{t('whatPageNowTitle')}</span>
                    <input
                      type="number"
                      min={Math.round(bOffset)}
                      max={Math.round(bEnd)}
                      value={customUnitInput}
                      onChange={(e) => setCustomUnitInput(e.target.value)}
                      className="w-20 h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono font-bold text-[var(--accent-text)]"
                    />
                    <span className="font-mono text-[var(--text-tertiary)]">
                      / {Math.round(bEnd)} {uShort}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustOpen(false)}
                      className="h-8 px-3 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={completing}
                      className="h-8 px-3.5 rounded-lg ui-btn-primary text-white font-semibold"
                    >
                      {t('save')} ✓
                    </button>
                  </div>
                </form>
              )}
            </div>
          )
        })() : (
          <div className="rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-7 space-y-3 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              {loading ? t('loading') : t('allDoneTodayTitle')}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">{t('allDoneTodayDesc')}</p>
            {tracks[0] && (
              <button
                type="button"
                onClick={() => onOpenTrackPlan(tracks[0].id)}
                className="h-9 px-4 rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold"
              >
                {t('openWeekScheduleLink')}
              </button>
            )}
          </div>
        )}

        {/* 3. Numbered Daily Queue (matches Figma 5:109) */}
        {(shownCompleted.length > 0 || shownFocus.length > 0) && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                {t('allDayQueueTitle')} ({shownCompleted.length + shownFocus.length} {t('stepsWord')} ·{' '}
                {formatDurationHuman(totalQueueHours, locale)})
              </h3>
              {tracks[0] && (
                <button
                  type="button"
                  onClick={() => onOpenTrackPlan(selectedFilterTrackId || hero?.track.id || tracks[0].id)}
                  className="text-[13px] font-medium text-[var(--accent-text)] hover:underline"
                >
                  {t('openWeekScheduleLink')}
                </button>
              )}
            </div>

            <div className="space-y-2">
              {shownCompleted.map((act, idx) => (
                <button
                  key={`done-${act.id}`}
                  type="button"
                  onClick={() => onOpenTrackPlan(act.track_id)}
                  className="w-full px-4 py-3.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-strong)] flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="font-mono text-xs text-[var(--text-tertiary)] shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-[14px] font-medium text-[var(--text-secondary)] line-through truncate">
                      {act.item_title}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--success-soft)] text-[var(--success)] text-[11.5px] font-medium">
                      {t('statusDone')} ✓
                    </span>
                    <span className="font-mono text-xs text-[var(--text-tertiary)]">
                      {formatDurationHuman(act.actual_hours || 0.25, locale)}
                    </span>
                  </div>
                </button>
              ))}

              {shownFocus.map((step, idx) => {
                const rowNum = shownCompleted.length + idx + 1
                const isFirst = idx === 0
                const sliceStr =
                  step.track.planning_unit === 'hours'
                    ? ''
                    : ` · ${formatUnitSliceHuman(step.focus.book_from_unit || 1, step.focus.book_target_unit || 1, step.track.planning_unit, locale)}`
                return (
                  <button
                    key={`${step.track.id}-${step.focus.item_id}`}
                    type="button"
                    onClick={() => onOpenTrackPlan(step.track.id)}
                    className="w-full px-4 py-3.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-strong)] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="font-mono text-xs text-[var(--text-tertiary)] shrink-0">
                        {String(rowNum).padStart(2, '0')}
                      </span>
                      <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {step.track.title} · {step.focus.title}
                        <span className="text-[var(--text-secondary)] font-normal">{sliceStr}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${
                          isFirst
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {isFirst ? t('focusNowBadge') : t('statusNext')}
                      </span>
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        {formatDurationHuman(step.focus.hours_today, locale)}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>

            <p className="text-[12.5px] text-[var(--text-tertiary)] leading-relaxed pt-1">
              {t('calmApsFootnote')}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
