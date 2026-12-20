import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatDurationHuman,
  formatHoursChip,
  formatUnitSliceHuman,
  localizeTemplate,
  parseSyllabusLines,
  simulateLiveForecast,
} from '../src/lib/apsHuman.ts'

test('formatDurationHuman & formatHoursChip format durations cleanly across ru/ko/en', () => {
  assert.equal(formatDurationHuman(0, 'ru'), '0 мин')
  assert.equal(formatDurationHuman(-2, 'ko'), '0분')
  assert.equal(formatDurationHuman(0.75, 'en'), '45m')
  assert.equal(formatDurationHuman(0.75, 'ru'), '45 мин')
  assert.equal(formatDurationHuman(0.75, 'ko'), '45분')
  assert.equal(formatDurationHuman(2, 'en'), '2h')
  assert.equal(formatDurationHuman(2, 'ru'), '2 ч')
  assert.equal(formatDurationHuman(2, 'ko'), '2시간')
  assert.equal(formatDurationHuman(1.25, 'ru'), '1 ч 15 мин')
  assert.equal(formatDurationHuman(1.25, 'ko'), '1시간 15분')
  assert.equal(formatDurationHuman(1.25, 'en'), '1h 15m')
  assert.equal(formatHoursChip(10.5, 'ru'), '10.5 ч')
  assert.equal(formatHoursChip(10.5, 'ko'), '10.5시간')
  assert.equal(formatHoursChip(2, 'en'), '2h')
})

test('formatUnitSliceHuman handles ranges, single units, and non-page units across locales', () => {
  assert.equal(formatUnitSliceHuman(69, 96, 'pages', 'ru'), 'стр. 69–96')
  assert.equal(formatUnitSliceHuman(69, 96, 'pages', 'ko'), '69–96쪽')
  assert.equal(formatUnitSliceHuman(69, 96, 'pages', 'en'), 'p. 69–96')
  assert.equal(formatUnitSliceHuman(42, 42, 'pages', 'ru'), 'стр. 42')
  assert.equal(formatUnitSliceHuman(50, 20, 'pages', 'en'), 'p. 50')
  assert.equal(formatUnitSliceHuman(1, 8, 'problems', 'ko'), '1–8 문제')
  assert.equal(formatUnitSliceHuman(1, 4, 'lectures', 'ko'), '1–4강')
  assert.equal(formatUnitSliceHuman(3, 5, 'lectures', 'ru'), '3–5 зан.')
})

test('localizeTemplate translates both metadata AND chapter titles/groups across ko/ru/en', () => {
  const ddia = {
    id: 'book-ddia',
    category: 'book',
    title: 'Original Title',
    author_or_meta: 'Original Meta',
    description: 'Original Desc',
    planning_unit: 'pages',
    total_units: 560,
    total_hours: 40,
    suggested_days: 28,
    chapters: [
      { group_name: 'Part I · Foundations', title: '1. Reliable, Scalable & Maintainable Apps', unit_size: 26, norm_hours: 2, priority: 1, sequential_prev: false },
      { group_name: 'Part I · Foundations', title: '2. Data Models and Query Languages', unit_size: 42, norm_hours: 3, priority: 1, sequential_prev: true },
    ],
  }
  const koLoc = localizeTemplate(ddia, 'ko')
  assert.match(koLoc.title, /데이터 중심 애플리케이션 설계/)
  assert.match(koLoc.chapters[0].group_name, /제1부/)
  assert.match(koLoc.chapters[0].title, /1장\./)

  const ruLoc = localizeTemplate(ddia, 'ru')
  assert.match(ruLoc.title, /Высоконагруженные приложения/)
  assert.match(ruLoc.chapters[0].group_name, /Часть I/)
  assert.match(ruLoc.chapters[1].title, /Модели данных/)

  const custom = { ...ddia, id: 'custom-user-plan' }
  assert.equal(localizeTemplate(custom, 'ko').title, 'Original Title')
  assert.equal(localizeTemplate(custom, 'ko').chapters[0].title, '1. Reliable, Scalable & Maintainable Apps')
})

test('parseSyllabusLines parses ko/ru/en TOCs, page ranges, hours, and dotted English unit abbreviations (p., prob., lec.)', () => {
  assert.deepEqual(parseSyllabusLines('   \n  \n ', 20, true, 'ko'), [])

  const toc = [
    '# Часть 1. Основы систем',
    'Глава 1. Надёжные системы — 38 стр.',
    'Глава 2. Модели данных — стр. 39–68',
    '# 제2부 분산 데이터',
    '5장. 복제(Replication) — 40쪽',
    '6장. 파티셔닝 실습 — 2.5시간',
    'Chapter 7: Transactions (p. 101-140)',
    'Chapter 8: Consensus & Raft',
    '1. Chapter 1 — 30 p.',
    '2. Arrays — 12 prob.',
    '3. Intro Lecture — 3 lec.',
    '1. Глава 1 — 30 стр.',
    '2장. 데이터 모델 — 39–68쪽',
  ].join('\n')

  const parsed = parseSyllabusLines(toc, 20, true, 'ru')
  assert.equal(parsed.length, 11)

  assert.equal(parsed[0].group_name, 'Часть 1. Основы систем')
  assert.equal(parsed[0].title, 'Глава 1. Надёжные системы')
  assert.equal(parsed[0].unit_size, 38)
  assert.equal(parsed[0].norm_hours, 1.9)
  assert.equal(parsed[0].sequential_prev, false)

  // Range стр. 39–68 -> 30 pages, NOT 68 pages
  assert.equal(parsed[1].title, 'Глава 2. Модели данных')
  assert.equal(parsed[1].unit_size, 30)
  assert.equal(parsed[1].norm_hours, 1.5)
  assert.equal(parsed[1].sequential_prev, true)

  assert.equal(parsed[2].group_name, '제2부 분산 데이터')
  assert.equal(parsed[2].unit_size, 40)

  assert.equal(parsed[3].norm_hours, 2.5)
  assert.equal(parsed[3].unit_size, 50)

  assert.equal(parsed[4].title, 'Chapter 7: Transactions')
  assert.equal(parsed[4].unit_size, 40)

  // Quick auto-split dotted English abbreviations ("p.", "prob.", "lec.") must parse cleanly without polluting title
  assert.equal(parsed[6].title, '1. Chapter 1')
  assert.equal(parsed[6].unit_size, 30)
  assert.equal(parsed[7].title, '2. Arrays')
  assert.equal(parsed[7].unit_size, 12)
  assert.equal(parsed[8].title, '3. Intro Lecture')
  assert.equal(parsed[8].unit_size, 3)
  assert.equal(parsed[9].title, '1. Глава 1')
  assert.equal(parsed[9].unit_size, 30)
  assert.equal(parsed[10].title, '2장. 데이터 모델')
  assert.equal(parsed[10].unit_size, 30)

  // Default group follows locale when no header is given
  const koNoHeader = parseSyllabusLines('1장. 저장소 엔진 - 40쪽', 20, true, 'ko')
  assert.equal(koNoHeader[0].group_name, '파트 1')
})

test('simulateLiveForecast produces disjoint slices, handles single/non-contiguous weekdays, and handles zero-hour calendars', () => {
  const emptyRes = simulateLiveForecast([], null, '2026-12-31', 'pages', 'ru')
  assert.equal(emptyRes.firstDays.length, 0)
  assert.equal(emptyRes.isComfortable, true)

  // 30 pages over 3h across 1.05h/day -> Day 1 ends at p.11, Day 2 MUST start at p.12 (not p.11!)
  const chapters30 = [
    { group_name: 'Part 1', title: 'Ch 1', unit_size: 30, norm_hours: 3.0, priority: 1, sequential_prev: false },
  ]
  const cal105 = {
    weekly_hours: { mon: 1.05, tue: 1.05, wed: 1.05, thu: 1.05, fri: 1.05, sat: 1.05, sun: 1.05 },
    wip_limit: 2,
    pace_factor: 1,
    safety_buffer_pct: 0,
    auto_replan: true,
    days_off: [],
  }
  const futureIso = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10)
  const disj = simulateLiveForecast(chapters30, cal105, futureIso, 'pages', 'en')
  assert.equal(disj.firstDays[0].sliceLabel, 'p. 1–11')
  assert.equal(disj.firstDays[1].sliceLabel, 'p. 12–21')
  assert.equal(disj.firstDays[2].sliceLabel, 'p. 22–30')

  // Single active day ('sat') -> '토' (NOT '토–토'!)
  const satOnlyCal = {
    ...cal105,
    weekly_hours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 4, sun: 0 },
  }
  assert.equal(simulateLiveForecast(chapters30, satOnlyCal, futureIso, 'pages', 'ko').activeDaysSummary, '토')

  // Non-contiguous active days ('mon', 'wed', 'fri') -> 'Пн, Ср, Пт' (NOT 'Пн–Пт'!)
  const mwfCal = {
    ...cal105,
    weekly_hours: { mon: 2, tue: 0, wed: 2, thu: 0, fri: 2, sat: 0, sun: 0 },
  }
  assert.equal(simulateLiveForecast(chapters30, mwfCal, futureIso, 'pages', 'ru').activeDaysSummary, 'Пн, Ср, Пт')

  const pastIso = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10)
  const overloaded = simulateLiveForecast(chapters30, cal105, pastIso, 'pages', 'en')
  assert.equal(overloaded.isComfortable, false)
  assert.ok(overloaded.bufferDays < 0)

  const zeroCal = {
    ...cal105,
    weekly_hours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
  }
  const zeroRes = simulateLiveForecast(chapters30, zeroCal, futureIso, 'pages', 'ru')
  assert.ok(zeroRes.firstDays.length >= 1)
})
