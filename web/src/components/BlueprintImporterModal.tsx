import React, { useEffect, useMemo, useState } from 'react'
import { Check, X } from 'lucide-react'
import { api, CalendarSettings, PlanTemplate, PlanTemplateChapter, Track } from '../lib/api'
import { useI18n } from '../i18n'
import {
  fmtUnitNum,
  formatDurationHuman,
  formatHoursChip,
  localizeTemplate,
  parseSyllabusLines,
  simulateLiveForecast,
  toLocalIsoDate,
  unitShort,
} from '../lib/apsHuman'

export { parseSyllabusLines }

export interface BlueprintImporterModalProps {
  /** Existing track ID when importing into an existing plan */
  trackId?: string
  /** Team ID when creating a brand-new book / course / goal plan */
  teamId?: string
  planningUnit?: 'pages' | 'lectures' | 'problems' | 'hours' | string
  calendar?: CalendarSettings | null
  onClose: () => void
  onImported?: () => void
  onCreatedTrack?: (track: Track) => void
}

export function BlueprintImporterModal({
  trackId,
  teamId,
  planningUnit: initialUnit = 'pages',
  calendar: propCalendar,
  onClose,
  onImported,
  onCreatedTrack,
}: BlueprintImporterModalProps) {
  const { t, locale } = useI18n()
  const isCreateMode = !trackId && !!teamId

  const [mode, setMode] = useState<'catalog' | 'paste' | 'auto' | 'blank'>('catalog')
  const [templates, setTemplates] = useState<PlanTemplate[]>([])
  const [calendar, setCalendar] = useState<CalendarSettings | null>(propCalendar || null)
  const [selectedTplId, setSelectedTplId] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const [unit, setUnit] = useState<'pages' | 'lectures' | 'problems' | 'hours'>(
    (initialUnit as 'pages' | 'lectures' | 'problems' | 'hours') || 'pages',
  )

  const defaultSpeedForUnit = (u: string) =>
    u === 'pages' ? 18 : u === 'problems' ? 1.5 : u === 'lectures' ? 1 : 1

  const [pacePerHour, setPacePerHour] = useState(String(defaultSpeedForUnit(initialUnit)))
  const [chainSeq, setChainSeq] = useState(true)

  // Target finish date for live APS forecast
  const [targetDue, setTargetDue] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 28)
    return toLocalIsoDate(d)
  })

  // Custom / Blank track metadata (used in paste, auto, or blank modes when creating)
  const [customTitle, setCustomTitle] = useState('')
  const [customDesc, setCustomDesc] = useState('')
  const [trackKind, setTrackKind] = useState<'individual' | 'together' | 'tasks'>('individual')

  const defaultSampleToc = (loc: string) =>
    loc === 'ru'
      ? '# Часть 1 · Конкурентность в Go\n1. Горутины и планировщик GMP — 38 стр\n2. Каналы, буферизация и select — 46 стр\n3. Пакет sync и атомики — 32 стр\n# Часть 2 · Продакшен и профилирование\n4. Контекст, отмена и таймауты — 28 стр\n5. Профилирование pprof и трассировка — 36 стр'
      : loc === 'ko'
        ? '# 파트 1 · 분산 저장소 기초\n1. 신뢰할 수 있는 시스템과 SLA - 34쪽\n2. 데이터 모델과 질의 언어 - 42쪽\n3. B-Tree와 LSM 저장소 엔진 - 46쪽\n# 파트 2 · 복제와 합의\n4. 리더 기반 복제와 지연 - 38쪽\n5. Raft 합의 알고리즘 - 48쪽'
        : '# Part 1 · Go Concurrency\n1. Goroutines & GMP Scheduler - 38p\n2. Channels, Buffering & Select - 46p\n3. Sync Primitives & Atomics - 32p\n# Part 2 · Production Systems\n4. Context, Cancellation & Timeouts - 28p\n5. Profiling with pprof & Tracing - 36p'

  // Paste TOC state (seeded with realistic example so user sees live recognition immediately)
  const [tocDirty, setTocDirty] = useState(false)
  const [rawToc, setRawToc] = useState(() => defaultSampleToc(locale))

  // Quick auto-split bar inside Paste / Auto modes
  const [totalUnits, setTotalUnits] = useState('360')
  const [chapterCount, setChapterCount] = useState('12')
  const [prefixDirty, setPrefixDirty] = useState(false)
  const [prefix, setPrefix] = useState(t('autoPrefixDefault'))

  useEffect(() => {
    if (!tocDirty) setRawToc(defaultSampleToc(locale))
    if (!prefixDirty) setPrefix(t('autoPrefixDefault'))
  }, [locale, tocDirty, prefixDirty])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    api
      .templates()
      .then((list) => {
        const safe = list || []
        setTemplates(safe)
        if (safe.length > 0) {
          const first = safe[0]
          setSelectedTplId(first.id)
          const u = (first.planning_unit as 'pages' | 'lectures' | 'problems' | 'hours') || 'pages'
          if (isCreateMode) setUnit(u)
          if (first.total_hours > 0 && first.total_units > 0) {
            setPacePerHour(String(Math.max(0.5, Math.round((first.total_units / first.total_hours) * 10) / 10)))
          }
          const d = new Date()
          d.setDate(d.getDate() + (first.suggested_days || 28))
          setTargetDue(toLocalIsoDate(d))
        }
      })
      .catch(() => {})
    if (!propCalendar) {
      api
        .calendar()
        .then((c) => setCalendar(c))
        .catch(() => {})
    }
  }, [])

  const selectCatalogTemplate = (tpl: PlanTemplate) => {
    setSelectedTplId(tpl.id)
    const u = (tpl.planning_unit as 'pages' | 'lectures' | 'problems' | 'hours') || 'pages'
    if (isCreateMode) setUnit(u)
    if (tpl.total_hours > 0 && tpl.total_units > 0) {
      setPacePerHour(String(Math.max(0.5, Math.round((tpl.total_units / tpl.total_hours) * 10) / 10)))
    }
    const d = new Date()
    d.setDate(d.getDate() + (tpl.suggested_days || 28))
    setTargetDue(toLocalIsoDate(d))
  }

  const effectiveUnit = useMemo(() => {
    if (!isCreateMode) return initialUnit
    if (mode === 'catalog') {
      const tpl = templates.find((x) => x.id === selectedTplId)
      return tpl?.planning_unit || unit
    }
    return unit
  }, [isCreateMode, initialUnit, mode, templates, selectedTplId, unit])

  const previewChapters: PlanTemplateChapter[] = useMemo(() => {
    if (mode === 'blank') return []
    const speed = Math.max(0.25, parseFloat(pacePerHour) || defaultSpeedForUnit(effectiveUnit))
    if (mode === 'catalog') {
      const tpl = templates.find((x) => x.id === selectedTplId)
      if (!tpl) return []
      const loc = localizeTemplate(tpl, locale)
      const baseSpeed = tpl.total_hours > 0 ? tpl.total_units / tpl.total_hours : speed
      const speedRatio = baseSpeed > 0 ? speed / baseSpeed : 1
      return loc.chapters.map((c, idx) => ({
        ...c,
        norm_hours: Math.max(0.5, Math.round((c.norm_hours / Math.max(0.3, speedRatio)) * 10) / 10),
        sequential_prev: chainSeq ? idx > 0 : false,
      }))
    }
    if (mode === 'paste') {
      return parseSyllabusLines(rawToc, speed, chainSeq, locale)
    }
    const tot = Math.max(1, parseFloat(totalUnits) || 120)
    const cnt = Math.max(1, Math.min(60, Math.round(parseFloat(chapterCount) || 10)))
    const baseSlice = Math.floor(tot / cnt)
    const rem = Math.round(tot) % cnt
    const partWord = locale === 'ru' ? 'Часть' : locale === 'ko' ? '파트' : 'Part'
    let cursor = 1
    return Array.from({ length: cnt }, (_, i) => {
      const sz = cnt === 1 ? tot : baseSlice + (i < rem ? 1 : 0)
      const end = cursor + sz - 1
      const rangeStr = sz >= 2 ? ` (${cursor}–${end})` : ''
      cursor = end + 1
      const titleHead = locale === 'ko' && prefix === '장' ? `${i + 1}장` : `${prefix} ${i + 1}`
      return {
        group_name: cnt >= 6 ? `${partWord} ${Math.floor(i / Math.ceil(cnt / 3)) + 1}` : `${partWord} 1`,
        title: `${titleHead}${rangeStr}`,
        unit_size: Math.max(1, sz),
        norm_hours: effectiveUnit === 'hours' ? Math.max(0.5, sz) : Math.max(0.5, Math.round((sz / speed) * 10) / 10),
        priority: 1,
        sequential_prev: chainSeq && i > 0,
      }
    })
  }, [mode, templates, selectedTplId, rawToc, pacePerHour, chainSeq, totalUnits, chapterCount, prefix, effectiveUnit, locale])

  const totalPreviewUnits = useMemo(
    () => Math.round(previewChapters.reduce((s, c) => s + (c.unit_size || 0), 0) * 10) / 10,
    [previewChapters],
  )
  const totalPreviewHours = useMemo(
    () => Math.round(previewChapters.reduce((s, c) => s + (c.norm_hours || 0), 0) * 10) / 10,
    [previewChapters],
  )

  const forecast = useMemo(
    () => simulateLiveForecast(previewChapters, calendar, targetDue, effectiveUnit, locale),
    [previewChapters, calendar, targetDue, effectiveUnit, locale],
  )

  const applyQuickSplitIntoPaste = () => {
    const tot = Math.max(1, Math.round(parseFloat(totalUnits) || 360))
    const cnt = Math.max(1, Math.min(60, Math.round(parseFloat(chapterCount) || 12)))
    const per = Math.max(1, Math.round(tot / cnt))
    const uLbl = unitShort(effectiveUnit, locale)
    const lines = Array.from({ length: cnt }, (_, i) => {
      const sz = i === cnt - 1 ? Math.max(1, tot - per * (cnt - 1)) : per
      const head = locale === 'ko' && prefix === '장' ? `${i + 1}장` : `${i + 1}. ${prefix} ${i + 1}`
      return `${head} — ${sz} ${uLbl}`
    })
    setTocDirty(true)
    setRawToc(lines.join('\n'))
  }

  const handleSubmit = async () => {
    if (busy) return
    if (!isCreateMode && previewChapters.length === 0) return
    setBusy(true)
    setErrorMsg('')
    try {
      if (isCreateMode && teamId) {
        const selectedTpl = templates.find((x) => x.id === selectedTplId)
        const locTpl = selectedTpl ? localizeTemplate(selectedTpl, locale) : null
        const resolvedTitle =
          mode === 'catalog'
            ? (customTitle.trim() || locTpl?.title || selectedTpl?.title || 'Book Plan')
            : (customTitle.trim() || previewChapters[0]?.title || t('untitled'))
        const resolvedDesc =
          mode === 'catalog'
            ? (customDesc.trim() || locTpl?.description || selectedTpl?.description || '')
            : customDesc.trim()

        const created = await api.createTrack({
          team_id: teamId,
          title: resolvedTitle,
          description: resolvedDesc,
          kind: mode === 'blank' ? trackKind : trackKind,
          planning_unit: effectiveUnit,
          due_date: targetDue,
        })
        if (previewChapters.length > 0) {
          await api.importBlueprint(created.id, previewChapters)
        }
        onCreatedTrack?.(created)
        onClose()
        return
      }

      if (trackId && previewChapters.length > 0) {
        await api.importBlueprint(trackId, previewChapters)
        onImported?.()
        onClose()
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save plan')
    } finally {
      setBusy(false)
    }
  }

  const uShort = unitShort(effectiveUnit, locale)

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center ui-overlay sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[1020px] rounded-t-[22px] sm:rounded-[22px] ui-modal overflow-hidden max-h-[93dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        <div className="p-5 sm:p-8 overflow-y-auto space-y-5">
          {/* Header (matches Figma 5:140 / 5:202) */}
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h2 className="text-[20px] sm:text-[24px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
                {isCreateMode ? t('studioCreateTitle') : t('studioImportTitle')}
              </h2>
              <p className="text-[13px] sm:text-[13.5px] text-[var(--text-secondary)]">
                {t('studioSubtitle')}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isCreateMode && mode !== 'catalog' && (
                <select
                  value={unit}
                  onChange={(e) => {
                    const nextU = e.target.value as 'pages' | 'lectures' | 'problems' | 'hours'
                    setUnit(nextU)
                    setPacePerHour(String(defaultSpeedForUnit(nextU)))
                  }}
                  className="h-8 px-3 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] border border-transparent text-xs font-semibold cursor-pointer"
                >
                  <option value="pages">{t('unitBadge')}: {t('unitPages')}</option>
                  <option value="problems">{t('unitBadge')}: {t('unitProblems')}</option>
                  <option value="lectures">{t('unitBadge')}: {t('unitLectures')}</option>
                  <option value="hours">{t('unitBadge')}: {t('unitHours')}</option>
                </select>
              )}
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11.5px] font-mono font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5"
              >
                <span>ESC</span>
                <X size={13} />
              </button>
            </div>
          </div>

          {/* 3 Blueprint Modes Segmented Control (matches Figma 5:146) */}
          <div className="p-1 rounded-[12px] bg-[var(--bg-sidebar)] border border-[var(--border-default)] grid grid-cols-1 sm:grid-cols-3 gap-1">
            {(
              [
                ['catalog', `${t('mode1Curated')} (${templates.length || 6})`],
                ['paste', t('mode2PasteToc')],
                ['auto', t('mode3SplitPages')],
              ] as const
            ).map(([id, label]) => {
              const active = mode === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`py-2 px-3 rounded-[9px] text-[12.5px] sm:text-[13px] transition-all text-center truncate ${
                    active
                      ? 'bg-[var(--bg-surface)] border border-[var(--border-default)] text-[var(--accent-text)] font-semibold shadow-2xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>

          {/* Two-Column Studio Split (matches Figma 5:153 & 5:209) */}
          <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
            {/* LEFT COLUMN: Interactive Input / Catalog */}
            <div className="space-y-3 min-w-0">
              {mode === 'catalog' && (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {templates.map((tpl) => {
                    const active = selectedTplId === tpl.id
                    const loc = localizeTemplate(tpl, locale)
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => selectCatalogTemplate(tpl)}
                        className={`w-full p-4 rounded-[14px] text-left transition-all border ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[1.5px] border-[var(--accent)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span
                            className={`text-[14px] sm:text-[14.5px] font-semibold leading-snug ${
                              active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {loc.title}
                          </span>
                          <span
                            className={`text-[12px] font-medium shrink-0 ${
                              active ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
                            }`}
                          >
                            {active ? t('selectedLabel') : t('selectActionLabel')}
                          </span>
                        </div>
                        <div className="text-[11.5px] font-mono text-[var(--text-secondary)] mt-1">
                          {loc.meta}
                        </div>
                        <div className="text-[12.5px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                          {loc.description}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}

              {mode === 'paste' && (
                <div className="space-y-3">
                  {isCreateMode && (
                    <input
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder={t('trackTitlePlaceholder')}
                      className="w-full h-10 px-3.5 text-sm font-medium"
                    />
                  )}
                  <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    {t('pasteTocHint')}
                  </div>
                  <textarea
                    rows={7}
                    value={rawToc}
                    onChange={(e) => {
                      setTocDirty(true)
                      setRawToc(e.target.value)
                    }}
                    placeholder={t('pasteTocPlaceholder')}
                    className="w-full p-3.5 text-[12.5px] font-mono leading-relaxed !border-[var(--accent)]/60"
                  />

                  {/* Quick Auto-Split Strip without TOC (matches Figma 5:200 bottom left) */}
                  <div className="p-3.5 rounded-[12px] bg-[var(--bg-sidebar)] border border-[var(--border-default)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {t('quickAutoSplitHint')}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)]">
                        <span className="text-[var(--text-tertiary)]">{t('totalLabel')}:</span>
                        <input
                          type="number"
                          min="1"
                          value={totalUnits}
                          onChange={(e) => setTotalUnits(e.target.value)}
                          className="w-16 !border-0 !p-0 !bg-transparent font-mono font-semibold text-xs"
                        />
                        <span className="font-mono text-[var(--text-secondary)]">{uShort}</span>
                      </div>
                      <span className="text-[var(--text-tertiary)]">÷</span>
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)]">
                        <input
                          type="number"
                          min="1"
                          max="60"
                          value={chapterCount}
                          onChange={(e) => setChapterCount(e.target.value)}
                          className="w-12 !border-0 !p-0 !bg-transparent font-mono font-semibold text-xs"
                        />
                        <span className="text-[var(--text-secondary)]">{t('autoPrefixDefault').toLowerCase()}</span>
                      </div>
                      <button
                        type="button"
                        onClick={applyQuickSplitIntoPaste}
                        className="h-7 px-3 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold hover:opacity-90"
                      >
                        {t('applyQuickSplitBtn')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {mode === 'auto' && (
                <div className="space-y-3.5">
                  {isCreateMode && (
                    <div>
                      <label className="block mb-1">{t('title')}</label>
                      <input
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder={t('trackTitlePlaceholder')}
                        className="w-full h-10 px-3.5 text-sm font-medium"
                      />
                    </div>
                  )}
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block mb-1">{t('autoTotalUnitsLabel')}</label>
                      <input
                        type="number"
                        min="1"
                        value={totalUnits}
                        onChange={(e) => setTotalUnits(e.target.value)}
                        className="w-full h-9 px-3 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block mb-1">{t('autoChaptersCountLabel')}</label>
                      <input
                        type="number"
                        min="1"
                        max="60"
                        value={chapterCount}
                        onChange={(e) => setChapterCount(e.target.value)}
                        className="w-full h-9 px-3 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block mb-1">{t('autoPrefixLabel')}</label>
                      <input
                        value={prefix}
                        onChange={(e) => {
                          setPrefixDirty(true)
                          setPrefix(e.target.value)
                        }}
                        className="w-full h-9 px-3 text-xs"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                    <input type="checkbox" checked={chainSeq} onChange={(e) => setChainSeq(e.target.checked)} />
                    <span>{t('chainSequentialLabel')}</span>
                  </label>

                  {/* Recognized Chapters List */}
                  <div className="p-3.5 rounded-[14px] bg-[var(--bg-sidebar)] border border-[var(--border-default)] space-y-2 max-h-[220px] overflow-y-auto">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-[var(--success)] font-semibold">{t('recognizedAutoHeader')}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--success-soft)] text-[var(--success)]">
                        {previewChapters.length} · {fmtUnitNum(totalPreviewUnits)} {uShort} · ~{formatHoursChip(totalPreviewHours, locale)}
                      </span>
                    </div>
                    {previewChapters.slice(0, 10).map((ch, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-2 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text-primary)] truncate">
                            {idx > 0 && chainSeq ? '↳ ' : ''}
                            {ch.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)]">
                            {ch.group_name} · {t('sequentialLabel')}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-[11px] shrink-0">
                          {fmtUnitNum(ch.unit_size)} {uShort} · {formatDurationHuman(ch.norm_hours, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'blank' && isCreateMode && (
                <div className="p-4 rounded-[14px] bg-[var(--bg-sidebar)] border border-[var(--border-default)] space-y-3.5">
                  <div>
                    <label className="block mb-1">{t('title')}</label>
                    <input
                      autoFocus
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder={t('trackTitlePlaceholder')}
                      className="w-full h-10 px-3.5 text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="block mb-1">{t('description')}</label>
                    <textarea
                      rows={2}
                      value={customDesc}
                      onChange={(e) => setCustomDesc(e.target.value)}
                      placeholder={t('trackDescPlaceholder')}
                      className="w-full p-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <div className="ui-section-label mb-1.5">{t('trackType')}</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['individual', t('individual'), t('trackSubPersonal')],
                          ['together', t('together'), t('trackSubShared')],
                          ['tasks', t('tasks'), t('trackSubTasks')],
                        ] as const
                      ).map(([val, lbl, sub]) => {
                        const active = trackKind === val
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setTrackKind(val)}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              active
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                                : 'bg-[var(--bg-surface)] border-[var(--border-default)]'
                            }`}
                          >
                            <div className={`text-xs font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
                              {lbl}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">{sub}</div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Optional toggle for Blank / Team Project or Collaborative mode when creating */}
              {isCreateMode && (
                <div className="flex items-center justify-between gap-3 pt-1 flex-wrap text-xs">
                  <button
                    type="button"
                    onClick={() => setMode(mode === 'blank' ? 'catalog' : 'blank')}
                    className="text-[var(--accent-text)] hover:underline font-medium"
                  >
                    {mode === 'blank' ? `← ${t('mode1Curated')}` : t('customBlankToggle')}
                  </button>
                  {mode !== 'blank' && (
                    <div className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)]">
                      <span>{t('trackType')}:</span>
                      {(
                        [
                          ['individual', t('individual')],
                          ['together', t('together')],
                          ['tasks', t('tasks')],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setTrackKind(k)}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            trackKind === k
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: Live APS Forecast Panel (matches Figma 5:179 & 5:221) */}
            <div className="rounded-[16px] bg-[var(--bg-sidebar)] border border-[var(--border-default)] p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-semibold tracking-[0.04em] text-[var(--accent-text)] uppercase">
                  {mode === 'paste' ? t('recognizedAutoHeader') : t('liveForecastHeader')}
                </span>
                {previewChapters.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--success-soft)] text-[var(--success)] font-mono text-[11px] font-medium">
                    {previewChapters.length} · {fmtUnitNum(totalPreviewUnits)} {uShort}
                  </span>
                )}
              </div>

              {/* Target Date Row */}
              {isCreateMode && (
                <div className="px-3 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">{t('targetFinishRow')}</span>
                  <input
                    type="date"
                    value={targetDue}
                    onChange={(e) => setTargetDue(e.target.value)}
                    className="!bg-transparent !border-0 !p-0 text-right font-mono font-medium text-[12px] text-[var(--text-primary)] cursor-pointer"
                  />
                </div>
              )}

              {/* Reading / Solving Speed Row */}
              {mode !== 'blank' && effectiveUnit !== 'hours' && (
                <div className="px-3 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">{t('readingSpeedRow')}</span>
                  <div className="inline-flex items-center gap-1 font-mono text-[12px] font-medium text-[var(--text-primary)]">
                    <span>~</span>
                    <input
                      type="number"
                      step="1"
                      min="0.5"
                      value={pacePerHour}
                      onChange={(e) => setPacePerHour(e.target.value)}
                      className="w-12 !bg-transparent !border-0 !p-0 text-right font-mono font-semibold text-[var(--accent-text)]"
                    />
                    <span>
                      {uShort} {t('perHourShort')}
                    </span>
                  </div>
                </div>
              )}

              {/* Weekly Rhythm Budget Row */}
              <div className="px-3 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-between gap-2 text-[12.5px]">
                <span className="text-[var(--text-secondary)]">{t('myWeeklyTimeRow')}</span>
                <span className="font-mono text-[12px] font-medium text-[var(--accent-text)]">
                  {formatHoursChip(forecast.weeklyHours, locale)} ({forecast.activeDaysSummary})
                </span>
              </div>

              {/* Comfort Verdict Card */}
              {previewChapters.length > 0 && (
                <div
                  className={`p-3.5 rounded-[12px] space-y-1 ${
                    forecast.isComfortable
                      ? 'bg-[var(--success-soft)] text-[var(--success)]'
                      : 'bg-[var(--warning-soft)] text-[var(--warning)]'
                  }`}
                >
                  <div className="text-[13px] font-semibold">
                    {forecast.isComfortable
                      ? `${t('verdictOnTimePrefix')} ${forecast.projectedFinishLabel} (${t('verdictMarginPrefix')} +${forecast.bufferDays} ${t('verdictDaysWord')})`
                      : `${t('verdictTightPrefix')} ${forecast.projectedFinishLabel}`}
                  </div>
                  <div className="text-[12px] text-[var(--text-primary)] leading-snug">
                    {forecast.isComfortable
                      ? `${t('verdictComfortBody')} ~${forecast.avgDailyUnits} ${uShort} ${t('verdictPerActiveDay')}`
                      : t('verdictTightBody')}
                  </div>
                </div>
              )}

              {/* Recognized Chapters list in Paste mode OR First 3 Days Schedule Preview */}
              {mode === 'paste' && previewChapters.length > 0 ? (
                <div className="space-y-1.5 max-h-[195px] overflow-y-auto pr-0.5">
                  {previewChapters.map((ch, i) => (
                    <div
                      key={i}
                      className="px-3 py-2 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)] truncate">
                          {i > 0 && chainSeq ? '↳ ' : ''}
                          {ch.title}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-tertiary)] truncate">
                          {ch.group_name} · {t('sequentialLabel')}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-[11px] shrink-0">
                        {fmtUnitNum(ch.unit_size)} {uShort} · {formatDurationHuman(ch.norm_hours, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                forecast.firstDays.length > 0 && (
                  <div className="space-y-1.5 pt-0.5">
                    <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      {t('first3DaysHeader')}
                    </div>
                    {forecast.firstDays.map((d, idx) => (
                      <div key={idx} className="text-[11.5px] font-mono text-[var(--text-primary)] truncate">
                        <span className="text-[var(--text-secondary)]">{d.dateLabel}</span> · {d.chapterTitle} ({d.sliceLabel})
                      </div>
                    ))}
                  </div>
                )
              )}

              {errorMsg && <div className="text-xs text-[var(--danger)]">{errorMsg}</div>}

              <button
                type="button"
                disabled={
                  busy ||
                  (!isCreateMode && previewChapters.length === 0) ||
                  (mode === 'blank' && !customTitle.trim()) ||
                  (mode !== 'blank' && previewChapters.length === 0)
                }
                onClick={handleSubmit}
                className="w-full h-10 px-4 rounded-[10px] ui-btn-primary disabled:opacity-45 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Check size={15} />
                <span>
                  {busy
                    ? t('saving')
                    : isCreateMode
                      ? t('createBookPlanCta')
                      : `${t('importChaptersCta')} (${previewChapters.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
