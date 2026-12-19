import React, { useEffect, useMemo, useState } from 'react'
import { BookOpen, Sparkles, ListPlus, Sliders, Check } from 'lucide-react'
import { api, PlanTemplate, PlanTemplateChapter } from '../lib/api'
import { useI18n } from '../i18n'
import { Badge, Kbd, Modal } from './UI'

export function parseSyllabusLines(
  raw: string,
  unitsPerHour: number,
  chainSequential: boolean,
): PlanTemplateChapter[] {
  const speed = Math.max(0.25, unitsPerHour || 14)
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  let currentGroup = 'Chapters'
  const out: PlanTemplateChapter[] = []

  for (const line of lines) {
    if (/^(#|part\b|часть\b|раздел\b|파트\b|단원\b)/i.test(line) && !/\d+\s*(p|стр|h|ч)?\s*$/i.test(line)) {
      currentGroup = line.replace(/^#+\s*/, '').trim() || currentGroup
      continue
    }
    const clean = line.replace(/^[-*•]\s*/, '').trim()
    if (!clean) continue

    // Match trailing unit size like "- 42p", "— 40 стр", "(60)", ": 3.5h"
    let unitSize = 0
    let normHours = 0
    let title = clean

    const hourMatch = clean.match(/(?:[-—–:|·]|\()\s*(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|ч|시간)\)?\s*$/i)
    const unitMatch = clean.match(/(?:[-—–:|·]|\()\s*(\d+(?:[.,]\d+)?)\s*(?:p|pp|pg|pages|стр|лекц|задач|문항|강|쪽)?\)?\s*$/i)

    if (hourMatch) {
      normHours = parseFloat(hourMatch[1].replace(',', '.')) || 2
      unitSize = Math.max(1, Math.round(normHours * speed * 10) / 10)
      title = clean.slice(0, hourMatch.index).trim()
    } else if (unitMatch) {
      unitSize = parseFloat(unitMatch[1].replace(',', '.')) || 20
      normHours = Math.max(0.5, Math.round((unitSize / speed) * 2) / 2)
      title = clean.slice(0, unitMatch.index).trim()
    } else {
      unitSize = Math.max(1, Math.round(speed * 2))
      normHours = 2.0
    }

    if (!title) title = clean
    out.push({
      group_name: currentGroup,
      title,
      unit_size: unitSize,
      norm_hours: normHours,
      priority: 1,
      sequential_prev: chainSequential && out.length > 0,
    })
  }
  return out
}

export function BlueprintImporterModal({
  trackId,
  planningUnit = 'pages',
  onClose,
  onImported,
}: {
  trackId: string
  planningUnit?: string
  onClose: () => void
  onImported: () => void
}) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'catalog' | 'paste' | 'auto'>('catalog')
  const [templates, setTemplates] = useState<PlanTemplate[]>([])
  const [selectedTplId, setSelectedTplId] = useState<string>('')
  const [busy, setBusy] = useState(false)

  const defaultSpeed =
    planningUnit === 'pages' ? 15 : planningUnit === 'problems' ? 1.5 : planningUnit === 'lectures' ? 1 : 1
  const [pacePerHour, setPacePerHour] = useState(String(defaultSpeed))
  const [chainSeq, setChainSeq] = useState(true)

  // Paste TOC state
  const [rawToc, setRawToc] = useState('')

  // Auto-split state
  const [totalUnits, setTotalUnits] = useState(planningUnit === 'pages' ? '360' : planningUnit === 'problems' ? '60' : '24')
  const [chapterCount, setChapterCount] = useState('12')
  const [prefix, setPrefix] = useState(t('autoPrefixDefault'))

  useEffect(() => {
    api
      .templates()
      .then((list) => {
        setTemplates(list || [])
        if (list && list.length > 0) setSelectedTplId(list[0].id)
      })
      .catch(() => {})
  }, [])

  const previewChapters: PlanTemplateChapter[] = useMemo(() => {
    const speed = Math.max(0.25, parseFloat(pacePerHour) || defaultSpeed)
    if (mode === 'catalog') {
      const tpl = templates.find((x) => x.id === selectedTplId)
      if (!tpl) return []
      return tpl.chapters.map((c, idx) => ({
        ...c,
        sequential_prev: chainSeq ? idx > 0 : false,
      }))
    }
    if (mode === 'paste') {
      return parseSyllabusLines(rawToc, speed, chainSeq)
    }
    const tot = Math.max(1, parseFloat(totalUnits) || 100)
    const cnt = Math.max(1, Math.min(60, Math.round(parseFloat(chapterCount) || 10)))
    const perChapter = Math.max(0.5, Math.round((tot / cnt) * 10) / 10)
    const hrsPer = Math.max(0.5, Math.round((perChapter / speed) * 2) / 2)
    return Array.from({ length: cnt }, (_, i) => ({
      group_name: `${prefix} 1–${cnt}`,
      title: `${prefix} ${i + 1}`,
      unit_size: perChapter,
      norm_hours: hrsPer,
      priority: 1,
      sequential_prev: chainSeq && i > 0,
    }))
  }, [mode, templates, selectedTplId, rawToc, pacePerHour, chainSeq, totalUnits, chapterCount, prefix, defaultSpeed])

  const totalPreviewHours = useMemo(
    () => Math.round(previewChapters.reduce((s, c) => s + c.norm_hours, 0) * 10) / 10,
    [previewChapters],
  )

  const handleImport = async () => {
    if (previewChapters.length === 0 || busy) return
    setBusy(true)
    try {
      await api.importBlueprint(trackId, previewChapters)
      onImported()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal size="lg" noBodyPadding title={t('blueprintModalTitle')} onClose={onClose}>
      <div className="flex flex-col">
        {/* Minimalist 3-Mode Segmented Bar */}
        <div className="px-5 sm:px-6 pt-3.5 pb-3 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              ['catalog', BookOpen, t('blueprintTabCatalog')],
              ['paste', ListPlus, t('blueprintTabPaste')],
              ['auto', Sliders, t('blueprintTabAuto')],
            ] as const
          ).map(([id, Icon, label]) => {
            const active = mode === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-all ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-2xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon size={13} className={active ? 'text-[var(--accent-text)]' : ''} />
                <span>{label}</span>
              </button>
            )
          })}
        </div>

        <div className="p-5 sm:p-6 space-y-4 max-h-[64vh] overflow-y-auto">
          {mode === 'catalog' && (
            <div className="grid sm:grid-cols-2 gap-2.5">
              {templates.map((tpl) => {
                const active = selectedTplId === tpl.id
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTplId(tpl.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                        : 'bg-[var(--bg-sidebar)]/70 border-[var(--border-default)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-xs font-semibold leading-snug ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
                        {tpl.title}
                      </span>
                      {active && <Check size={14} className="text-[var(--accent-text)] shrink-0 mt-0.5" />}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-tertiary)] mt-1">{tpl.author_or_meta}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] mt-1.5 line-clamp-2">{tpl.description}</div>
                  </button>
                )
              })}
            </div>
          )}

          {mode === 'paste' && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{t('pasteTocHint')}</p>
              <textarea
                rows={6}
                autoFocus
                value={rawToc}
                onChange={(e) => setRawToc(e.target.value)}
                placeholder={t('pasteTocPlaceholder')}
                className="w-full p-3 text-xs font-mono leading-relaxed"
              />
              <div className="max-w-[220px]">
                <label className="block mb-1">{t('pacePerHourLabel')}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={pacePerHour}
                  onChange={(e) => setPacePerHour(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {mode === 'auto' && (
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
                <label className="block mb-1">{t('pacePerHourLabel')}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={pacePerHour}
                  onChange={(e) => setPacePerHour(e.target.value)}
                  className="w-full h-9 px-3 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block mb-1">{t('autoPrefixLabel')}</label>
                <input
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  className="w-full h-9 px-3 text-xs"
                />
              </div>
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input type="checkbox" checked={chainSeq} onChange={(e) => setChainSeq(e.target.checked)} />
            <span>{t('chainSequentialLabel')}</span>
          </label>

          {/* Compact Live APS Preview */}
          {previewChapters.length > 0 && (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-app)] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="ui-section-label inline-flex items-center gap-1.5">
                  <Sparkles size={12} className="text-[var(--accent-text)]" />
                  {t('previewChaptersLabel')} ({previewChapters.length})
                </span>
                <Badge tone="accent">~{totalPreviewHours}h</Badge>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-[var(--border-default)]/60 text-xs">
                {previewChapters.map((ch, idx) => (
                  <div key={idx} className="py-1.5 flex items-center justify-between gap-3">
                    <span className="truncate text-[var(--text-primary)]">
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)] mr-2">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {ch.title}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-tertiary)] shrink-0">
                      {ch.unit_size} · ~{ch.norm_hours}h
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center justify-between gap-2">
          <span className="text-xs font-mono text-[var(--text-tertiary)]">
            {previewChapters.length} · ~{totalPreviewHours}h
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={busy || previewChapters.length === 0}
              onClick={handleImport}
              className="h-8 px-4 rounded-lg ui-btn-primary disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <span>{busy ? '…' : `${t('importCountBtn')} (${previewChapters.length})`}</span>
              <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
