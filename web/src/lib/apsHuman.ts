import type { CalendarSettings, PlanTemplate, PlanTemplateChapter } from './api'
import type { Locale } from '../i18n'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const MON_FIRST_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

const SHORT_WD: Record<string, Record<Locale, string>> = {
  mon: { ru: 'Пн', en: 'Mon', ko: '월' },
  tue: { ru: 'Вт', en: 'Tue', ko: '화' },
  wed: { ru: 'Ср', en: 'Wed', ko: '수' },
  thu: { ru: 'Чт', en: 'Thu', ko: '목' },
  fri: { ru: 'Пт', en: 'Fri', ko: '금' },
  sat: { ru: 'Сб', en: 'Sat', ko: '토' },
  sun: { ru: 'Вс', en: 'Sun', ko: '일' },
}

export function toLocalIsoDate(dt: Date = new Date()): string {
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function unitShort(unit: string | undefined, locale: Locale): string {
  const u = (unit || 'pages').toLowerCase()
  if (u === 'pages') return locale === 'ru' ? 'стр.' : locale === 'ko' ? '쪽' : 'p.'
  if (u === 'problems') return locale === 'ru' ? 'задач' : locale === 'ko' ? '문제' : 'prob.'
  if (u === 'lectures') return locale === 'ru' ? 'зан.' : locale === 'ko' ? '강' : 'lec.'
  return locale === 'ru' ? 'ч' : locale === 'ko' ? '시간' : 'h'
}

export function formatHoursChip(hours: number | undefined, locale: Locale): string {
  const v = fmtUnitNum(Math.max(0, Number(hours) || 0))
  if (locale === 'ru') return `${v} ч`
  if (locale === 'ko') return `${v}시간`
  return `${v}h`
}

export function formatDurationHuman(hours: number, locale: Locale): string {
  const safe = Math.max(0, Number(hours) || 0)
  const totalMins = Math.round(safe * 60)
  if (totalMins <= 0) {
    return locale === 'ru' ? '0 мин' : locale === 'ko' ? '0분' : '0m'
  }
  const h = Math.floor(totalMins / 60)
  const m = totalMins % 60
  if (h === 0) {
    return locale === 'ru' ? `${m} мин` : locale === 'ko' ? `${m}분` : `${m}m`
  }
  if (m === 0) {
    return locale === 'ru' ? `${h} ч` : locale === 'ko' ? `${h}시간` : `${h}h`
  }
  if (locale === 'ru') return `${h} ч ${m} мин`
  if (locale === 'ko') return `${h}시간 ${m}분`
  return `${h}h ${m}m`
}

export function formatDateShort(iso: string | undefined, locale: Locale): string {
  if (!iso) return '—'
  const clean = iso.slice(0, 10)
  const d = new Date(`${clean}T00:00:00`)
  if (Number.isNaN(d.getTime())) return clean
  const loc = locale === 'ko' ? 'ko-KR' : locale === 'ru' ? 'ru-RU' : 'en-US'
  return d.toLocaleDateString(loc, { day: 'numeric', month: 'short' }).replace(/\.$/, '')
}

export function formatDateWithWeekday(iso: string, locale: Locale): string {
  const clean = iso.slice(0, 10)
  const d = new Date(`${clean}T00:00:00`)
  if (Number.isNaN(d.getTime())) return clean
  const wd = SHORT_WD[DAY_KEYS[d.getDay()]]?.[locale] || ''
  return `${wd} ${formatDateShort(clean, locale)}`
}

export function fmtUnitNum(v: number | undefined): string {
  const n = Number(v) || 0
  return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1)
}

export function formatUnitSliceHuman(
  fromU: number | undefined,
  toU: number | undefined,
  unit: string | undefined,
  locale: Locale,
): string {
  const u = (unit || 'pages').toLowerCase()
  const f = Math.round(Number(fromU) || 1)
  const t = Math.max(f, Math.round(Number(toU) || f))
  if (u === 'pages') {
    if (locale === 'ru') return f === t ? `стр. ${f}` : `стр. ${f}–${t}`
    if (locale === 'ko') return f === t ? `${f}쪽` : `${f}–${t}쪽`
    return f === t ? `p. ${f}` : `p. ${f}–${t}`
  }
  const s = unitShort(u, locale)
  if (locale === 'ko' && (u === 'lectures' || u === 'hours')) {
    return f === t ? `${f}${s}` : `${f}–${t}${s}`
  }
  return f === t ? `${f} ${s}` : `${f}–${t} ${s}`
}

interface LocalizedChapterText {
  group: string
  title: string
}

const TEMPLATE_I18N: Record<
  string,
  Record<
    Locale,
    {
      title: string
      meta: string
      description: string
      chapters?: LocalizedChapterText[]
    }
  >
> = {
  'book-ddia': {
    en: {
      title: 'Designing Data-Intensive Applications (DDIA)',
      meta: 'Martin Kleppmann · 560 pages · 12 chapters',
      description: 'Storage engines, B-Trees vs LSM, replication, partitioning, transactions, and Raft.',
    },
    ru: {
      title: 'Высоконагруженные приложения (DDIA)',
      meta: 'Мартин Клеппман · 560 стр · 12 глав',
      description: 'Хранилища, индексы, репликация, шардирование, транзакции и консенсус Raft.',
      chapters: [
        { group: 'Часть I · Основы систем данных', title: '1. Надёжные, масштабируемые и удобные приложения' },
        { group: 'Часть I · Основы систем данных', title: '2. Модели данных и языки запросов' },
        { group: 'Часть I · Основы систем данных', title: '3. Хранение и извлечение (LSM и B-деревья)' },
        { group: 'Часть I · Основы систем данных', title: '4. Кодирование и эволюция схем' },
        { group: 'Часть II · Распределённые данные', title: '5. Репликация' },
        { group: 'Часть II · Распределённые данные', title: '6. Партиционирование (шардирование)' },
        { group: 'Часть II · Распределённые данные', title: '7. Транзакции и уровни изоляции' },
        { group: 'Часть II · Распределённые данные', title: '8. Проблемы распределённых систем' },
        { group: 'Часть II · Распределённые данные', title: '9. Согласованность и консенсус (Raft / Paxos)' },
        { group: 'Часть III · Производные данные', title: '10. Пакетная обработка' },
        { group: 'Часть III · Производные данные', title: '11. Потоковая обработка' },
        { group: 'Часть III · Производные данные', title: '12. Будущее систем данных' },
      ],
    },
    ko: {
      title: '데이터 중심 애플리케이션 설계 (DDIA)',
      meta: '마틴 클레프만 · 560쪽 · 12개 장',
      description: '저장소 엔진(LSM·B-Tree), 복제, 파티셔닝, 트랜잭션, 분산 합의(Raft) 완독 플랜.',
      chapters: [
        { group: '제1부 · 데이터 시스템의 기초', title: '1장. 신뢰할 수 있고 확장 가능하며 유지보수하기 쉬운 애플리케이션' },
        { group: '제1부 · 데이터 시스템의 기초', title: '2장. 데이터 모델과 질의 언어' },
        { group: '제1부 · 데이터 시스템의 기초', title: '3장. 저장소와 검색 (LSM-Tree와 B-Tree)' },
        { group: '제1부 · 데이터 시스템의 기초', title: '4장. 부호화와 발전 (스키마 진화)' },
        { group: '제2부 · 분산 데이터', title: '5장. 복제 (Replication)' },
        { group: '제2부 · 분산 데이터', title: '6장. 파티셔닝 (Sharding)' },
        { group: '제2부 · 분산 데이터', title: '7장. 트랜잭션과 격리 수준' },
        { group: '제2부 · 분산 데이터', title: '8장. 분산 시스템의 문제점' },
        { group: '제2부 · 분산 데이터', title: '9장. 일관성과 합의 (Raft / Paxos)' },
        { group: '제3부 · 파생 데이터', title: '10장. 일괄 처리 (Batch Processing)' },
        { group: '제3부 · 파생 데이터', title: '11장. 스트림 처리 (Stream Processing)' },
        { group: '제3부 · 파생 데이터', title: '12장. 데이터 시스템의 미래' },
      ],
    },
  },
  'book-ostep': {
    en: {
      title: 'Operating Systems: Three Easy Pieces (OSTEP)',
      meta: 'Arpaci-Dusseau · 480 pages · 6 modules',
      description: 'CPU & memory virtualization, concurrency primitives, and crash-consistent filesystems.',
    },
    ru: {
      title: 'Операционные системы: Три простые части (OSTEP)',
      meta: 'Arpaci-Dusseau · 480 стр · 6 модулей',
      description: 'Виртуализация CPU и памяти, многопоточность и надёжные файловые системы.',
      chapters: [
        { group: '1 · Виртуализация', title: 'Процессы, API процессора и прямое выполнение' },
        { group: '1 · Виртуализация', title: 'Планирование CPU и очереди MLFQ' },
        { group: '1 · Виртуализация', title: 'Адресные пространства, страницы и TLB' },
        { group: '2 · Конкурентность', title: 'Потоки, мьютексы и условные переменные' },
        { group: '2 · Конкурентность', title: 'Семафоры и типовые ошибки синхронизации' },
        { group: '3 · Надёжное хранение', title: 'Устройства ввода-вывода, ФС и журналирование' },
      ],
    },
    ko: {
      title: '운영체제: 아주 쉬운 세 가지 이야기 (OSTEP)',
      meta: 'Arpaci-Dusseau · 480쪽 · 6개 핵심 모듈',
      description: 'CPU·메모리 가상화, 병행성 제어, 파일 시스템 및 복구 구조를 단계별로 학습.',
      chapters: [
        { group: '1부 · 가상화', title: '프로세스, CPU API 및 제한적 직접 실행' },
        { group: '1부 · 가상화', title: 'CPU 스케줄링과 다단계 피드백 큐(MLFQ)' },
        { group: '1부 · 가상화', title: '주소 공간, 페이징 및 TLB 구조' },
        { group: '2부 · 병행성', title: '스레드, 락(Lock) 및 조건 변수' },
        { group: '2부 · 병행성', title: '세마포어와 대표적인 동시성 버그 분석' },
        { group: '3부 · 영속성', title: 'I/O 장치, 파일 시스템 및 크래시 일관성' },
      ],
    },
  },
  'book-gopl': {
    en: {
      title: 'Concurrency & Systems in Go',
      meta: 'Donovan & Kernighan · 360 pages · 8 modules',
      description: 'Idiomatic Go architecture, goroutines, channels, sync primitives, and pprof profiling.',
    },
    ru: {
      title: 'Конкурентность и системы на Go',
      meta: 'Донован и Керниган · 360 стр · 8 модулей',
      description: 'Горутины, каналы, select, примитивы sync, чистая архитектура и профилирование pprof.',
      chapters: [
        { group: 'Основы языка', title: '1. Структура программы, типы и срезы' },
        { group: 'Основы языка', title: '2. Функции, методы и интерфейсы' },
        { group: 'Конкурентность', title: '3. Горутины и буферизованные каналы' },
        { group: 'Конкурентность', title: '4. Мультиплексирование select и отмена контекста' },
        { group: 'Конкурентность', title: '5. Пакет sync, мьютексы и детектор гонок' },
        { group: 'Продакшен', title: '6. Пакеты, модули и чистая архитектура' },
        { group: 'Продакшен', title: '7. Тестирование, бенчмарки и pprof' },
        { group: 'Продакшен', title: '8. HTTP/2, Context и плавная остановка сервера' },
      ],
    },
    ko: {
      title: 'Go 동시성 & 백엔드 시스템 프로그래밍',
      meta: 'Donovan & Kernighan · 360쪽 · 8개 모듈',
      description: '고루틴, 채널, 동기화 프리미티브, 클린 아키텍처 및 pprof 성능 프로파일링.',
      chapters: [
        { group: '핵심 문법', title: '1장. 프로그램 구조, 기본 타입과 슬라이스' },
        { group: '핵심 문법', title: '2장. 함수, 메서드 및 인터페이스 설계' },
        { group: '동시성 모델', title: '3장. 고루틴과 버퍼/비버퍼 채널' },
        { group: '동시성 모델', title: '4장. select 다중화와 취소 제어' },
        { group: '동시성 모델', title: '5장. 공유 메모리 동기화와 레이스 디텍터' },
        { group: '실전 서버', title: '6장. 패키지, 모듈 및 클린 아키텍처' },
        { group: '실전 서버', title: '7장. 단위 테스트, 벤치마크 및 pprof 분석' },
        { group: '실전 서버', title: '8장. HTTP/2, Context 및 무중단 종료' },
      ],
    },
  },
  'exam-blind75': {
    en: {
      title: 'Algorithms & Coding Patterns (Blind 75)',
      meta: '75 curated problems · 9 core patterns',
      description: 'From Arrays & Two Pointers to Trees, Graphs, Topological Sort, and Dynamic Programming.',
    },
    ru: {
      title: 'Алгоритмы и паттерны (Blind 75 / NeetCode)',
      meta: '75 ключевых задач · 9 разделов',
      description: 'От массивов и двух указателей до деревьев, графов и динамического программирования.',
      chapters: [
        { group: 'Базовые паттерны', title: 'Массивы, хеш-таблицы и префиксные суммы' },
        { group: 'Базовые паттерны', title: 'Два указателя и скользящее окно' },
        { group: 'Структуры данных', title: 'Стек, монотонная очередь и бинарный поиск' },
        { group: 'Структуры данных', title: 'Связные списки и деревья (DFS / BFS)' },
        { group: 'Структуры данных', title: 'Префиксные деревья (Trie) и кучи (Heap)' },
        { group: 'Продвинутые темы', title: 'Перебор с возвратом (Backtracking)' },
        { group: 'Продвинутые темы', title: 'Графы, топосорт и кратчайшие пути' },
        { group: 'Продвинутые темы', title: 'Одномерное и двумерное ДП' },
        { group: 'Продвинутые темы', title: 'Интервалы и жадные алгоритмы' },
      ],
    },
    ko: {
      title: '알고리즘 & 코딩 테스트 핵심 75선 (Blind 75)',
      meta: '핵심 75문제 · 9가지 필수 패턴',
      description: '배열·투 포인터부터 트리, 그래프 위상 정렬, 동적 계획법(DP)까지 체계적 정복.',
      chapters: [
        { group: '기초 핵심', title: '배열, 해시맵 및 누적 합(Prefix Sum)' },
        { group: '기초 핵심', title: '투 포인터 & 슬라이딩 윈도우' },
        { group: '자료구조', title: '스택, 단조 큐 및 이진 탐색' },
        { group: '자료구조', title: '연결 리스트 및 트리 탐색 (DFS / BFS)' },
        { group: '자료구조', title: '트라이(Trie) 및 우선순위 큐(Heap)' },
        { group: '심화 알고리즘', title: '백트래킹 & 조합 탐색' },
        { group: '심화 알고리즘', title: '그래프, 위상 정렬 및 최단 경로' },
        { group: '심화 알고리즘', title: '1차원 및 2차원 동적 계획법 (DP)' },
        { group: '심화 알고리즘', title: '구간 병합 및 그리디 최적화' },
      ],
    },
  },
  'exam-topik': {
    en: {
      title: 'TOPIK II (한국어능력시험) · 4-Week Plan',
      meta: '24 sessions · Reading, Listening & Essay 54',
      description: 'Step-by-step preparation roadmap including chart analysis (Q53) and essay structure (Q54).',
      chapters: [
        { group: 'Week 1 · Grammar', title: 'Core Intermediate/Advanced Grammar & Connectors' },
        { group: 'Week 1 · Reading', title: 'Reading Strategies (Main Idea & Inference)' },
        { group: 'Week 2 · Listening', title: 'Listening Dialogues, News & Interviews' },
        { group: 'Week 3 · Writing', title: 'Writing Q51–52 Fill-in & Q53 Chart Summary' },
        { group: 'Week 3 · Writing', title: 'Writing Q54 Long Essay Structure & Practice' },
        { group: 'Week 4 · Mock Exams', title: '3 Full Timed Past Papers & Error Review' },
      ],
    },
    ru: {
      title: 'TOPIK II (한국어능력시험) · План на 4 недели',
      meta: '24 занятия · Грамматика, Чтение, Эссе 54',
      description: 'Пошаговый график подготовки с разбором структуры письменной части (53–54).',
      chapters: [
        { group: 'Неделя 1 · Грамматика', title: 'Ключевая грамматика и связки среднего/высокого уровня' },
        { group: 'Неделя 1 · Чтение', title: 'Стратегии чтения (главная мысль и пропуски)' },
        { group: 'Неделя 2 · Аудирование', title: 'Аудирование: новости, интервью и лекции' },
        { group: 'Неделя 3 · Письмо', title: 'Письмо 51–52 и описание графиков (задание 53)' },
        { group: 'Неделя 3 · Письмо', title: 'Структура и аргументация эссе (задание 54)' },
        { group: 'Неделя 4 · Практика', title: '3 полных пробных теста на время и разбор ошибок' },
      ],
    },
    ko: {
      title: 'TOPIK II (한국어능력시험) 4주 완성 플랜',
      meta: '24강 · 읽기 · 듣기 · 쓰기 53·54번 실전',
      description: '기출 유형 분석부터 도표 요약(53번), 장문 논술(54번), 실전 모의고사까지 4주 계획표.',
    },
  },
  'goal-mvp-ship': {
    en: {
      title: 'Ship Open-Source Product / Capstone MVP',
      meta: '6 milestones · End-to-end delivery',
      description: 'PostgreSQL schema, core engine, minimalist UI, automated tests, Docker CI/CD, and docs.',
    },
    ru: {
      title: 'Запуск продукта / Дипломный MVP до релиза',
      meta: '6 этапов · Полный цикл разработки',
      description: 'Схема БД, ядро и тесты, чистый интерфейс, авторизация, Docker CI/CD и документация.',
      chapters: [
        { group: '1 · Архитектура', title: 'Постановка задачи, схема PostgreSQL и API-контракт' },
        { group: '2 · Ядро системы', title: 'Доменная логика, алгоритмы и модульные тесты' },
        { group: '3 · Интерфейс', title: 'Минималистичный веб и нативный клиент' },
        { group: '4 · Интеграция', title: 'Авторизация, live-синхронизация и крайние случаи' },
        { group: '5 · Релиз', title: 'Docker / CI-CD конвейер и деплой на сервер' },
        { group: '6 · Защита', title: 'Документация, схемы архитектуры и финальное демо' },
      ],
    },
    ko: {
      title: '오픈소스 프로덕트 / 캡스톤 MVP 완주 플랜',
      meta: '6단계 마일스톤 · 설계부터 배포까지',
      description: 'DB 스키마 설계, 핵심 도메인 엔진, 미니멀 UI, 테스트, Docker 배포 및 최종 보고서.',
      chapters: [
        { group: '1단계 · 아키텍처', title: '요구사항 정의, PostgreSQL 스키마 및 API 설계' },
        { group: '2단계 · 핵심 엔진', title: '도메인 로직, 스케줄링 알고리즘 및 단위 테스트' },
        { group: '3단계 · 인터페이스', title: '미니멀 웹 및 네이티브 앱 화면 구현' },
        { group: '4단계 · 통합 검증', title: '인증, 실시간 동기화 및 예외 케이스 보완' },
        { group: '5단계 · 배포 자동화', title: 'Docker / CI-CD 파이프라인 및 실서버 배포' },
        { group: '6단계 · 최종 정리', title: 'README, 아키텍처 다이어그램 및 시연 준비' },
      ],
    },
  },
}

export function localizeTemplate(tpl: PlanTemplate, locale: Locale) {
  const hit = TEMPLATE_I18N[tpl.id]?.[locale]
  const chapters: PlanTemplateChapter[] = (tpl.chapters || []).map((ch, idx) => {
    const locCh = hit?.chapters?.[idx]
    if (!locCh) return ch
    return {
      ...ch,
      group_name: locCh.group,
      title: locCh.title,
    }
  })
  return {
    title: hit?.title || tpl.title,
    meta: hit?.meta || tpl.author_or_meta,
    description: hit?.description || tpl.description,
    chapters,
  }
}

export interface LiveForecastPreviewDay {
  dateIso: string
  dateLabel: string
  chapterTitle: string
  sliceLabel: string
  hoursLabel: string
}

export interface LiveForecastSummary {
  projectedFinishIso: string
  projectedFinishLabel: string
  targetDueIso: string
  targetDueLabel: string
  weeklyHours: number
  activeDaysSummary: string
  bufferDays: number
  isComfortable: boolean
  avgDailyUnits: number
  firstDays: LiveForecastPreviewDay[]
}

export function simulateLiveForecast(
  chapters: PlanTemplateChapter[],
  cal: CalendarSettings | null | undefined,
  targetDueIso: string,
  planningUnit: string,
  locale: Locale,
): LiveForecastSummary {
  const wh = cal?.weekly_hours || { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 4, sun: 0 }
  const bufPct = cal?.safety_buffer_pct !== undefined ? cal.safety_buffer_pct : 15
  const effRatio = Math.max(0.5, 1 - Math.min(50, Math.max(0, bufPct)) / 100)
  const pace = cal?.pace_factor && cal.pace_factor > 0.2 ? cal.pace_factor : 1.0
  const daysOffMap = new Map<string, number>()
  for (const d of cal?.days_off || []) {
    daysOffMap.set(d.date, Math.max(0, d.available_hours))
  }

  const weeklyHours = Math.round(MON_FIRST_KEYS.reduce((s, k) => s + Math.max(0, Number(wh[k]) || 0), 0) * 10) / 10
  const activeKeys = MON_FIRST_KEYS.filter((k) => (Number(wh[k]) || 0) > 0)
  let activeDaysSummary = locale === 'ru' ? '0 дн.' : locale === 'ko' ? '0일' : '0d'
  if (activeKeys.length === 1) {
    activeDaysSummary = SHORT_WD[activeKeys[0]][locale]
  } else if (activeKeys.length > 1) {
    const firstIdx = MON_FIRST_KEYS.indexOf(activeKeys[0])
    const lastIdx = MON_FIRST_KEYS.indexOf(activeKeys[activeKeys.length - 1])
    const isContiguous = lastIdx - firstIdx === activeKeys.length - 1
    activeDaysSummary = isContiguous
      ? `${SHORT_WD[activeKeys[0]][locale]}–${SHORT_WD[activeKeys[activeKeys.length - 1]][locale]}`
      : activeKeys.map((k) => SHORT_WD[k][locale]).join(', ')
  }

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const availOn = (dt: Date) => {
    const iso = toLocalIsoDate(dt)
    if (daysOffMap.has(iso)) return daysOffMap.get(iso)! * effRatio
    const key = DAY_KEYS[dt.getDay()]
    return Math.max(0, Number(wh[key]) || 0) * effRatio
  }

  if (chapters.length === 0) {
    const fallbackIso = targetDueIso || toLocalIsoDate(new Date(today.getTime() + 14 * 86400000))
    const todayIso = toLocalIsoDate(today)
    return {
      projectedFinishIso: todayIso,
      projectedFinishLabel: formatDateShort(todayIso, locale),
      targetDueIso: fallbackIso,
      targetDueLabel: formatDateShort(fallbackIso, locale),
      weeklyHours,
      activeDaysSummary,
      bufferDays: 14,
      isComfortable: true,
      avgDailyUnits: 0,
      firstDays: [],
    }
  }

  const discreteUnits = (planningUnit || 'pages').toLowerCase() !== 'hours'

  // Pack chapters across calendar days with disjoint unit cursors
  let cumUnits = 0
  const items = chapters.map((ch) => {
    const us = Math.max(0.5, Number(ch.unit_size) || 10)
    const nh = Math.max(0.25, (Number(ch.norm_hours) || 1) / pace)
    const startU = discreteUnits && us >= 1 ? cumUnits + 1 : cumUnits
    cumUnits += us
    return {
      title: ch.title,
      us,
      nh,
      startU,
      endU: cumUnits,
      offset: cumUnits - us,
    }
  })

  const dayEntries = new Map<
    number,
    { dateIso: string; firstTitle: string; lastTitle: string; fromU: number; toU: number; hours: number }
  >()

  let curDay = 0
  let dayUsed = 0

  for (const it of items) {
    let leftHrs = it.nh
    let spentOnItem = 0
    let cursorU = it.offset
    let guard = 0
    while (leftHrs > 0.01 && guard < 365) {
      guard++
      const dt = new Date(today.getTime() + curDay * 86400000)
      let cap = availOn(dt)
      if (cap <= 0.02 && weeklyHours <= 0.02) cap = 1.5
      const free = cap - dayUsed
      if (free > 0.05) {
        const take = Math.min(leftHrs, free)
        spentOnItem += take
        const nextU = it.us * (spentOnItem / it.nh)
        let fU: number
        let tU: number
        if (discreteUnits && it.us >= 1) {
          fU = Math.min(it.endU, Math.max(it.startU, Math.round(cursorU) + 1))
          tU = Math.min(it.endU, Math.max(fU, Math.round(it.offset + nextU)))
          cursorU = tU
        } else {
          fU = Math.min(it.endU, cursorU)
          tU = Math.min(it.endU, Math.max(fU, it.offset + nextU))
          cursorU = tU
        }
        const iso = toLocalIsoDate(dt)
        const prevEntry = dayEntries.get(curDay)
        if (!prevEntry) {
          dayEntries.set(curDay, {
            dateIso: iso,
            firstTitle: it.title,
            lastTitle: it.title,
            fromU: fU,
            toU: tU,
            hours: take,
          })
        } else {
          prevEntry.lastTitle = it.title
          prevEntry.toU = tU
          prevEntry.hours += take
        }
        dayUsed += take
        leftHrs -= take
      }
      if (leftHrs > 0.01) {
        curDay++
        dayUsed = 0
      }
    }
  }

  const finishDt = new Date(today.getTime() + curDay * 86400000)
  const projectedFinishIso = toLocalIsoDate(finishDt)

  const resolvedDueIso =
    targetDueIso && !Number.isNaN(new Date(`${targetDueIso}T00:00:00`).getTime())
      ? targetDueIso
      : toLocalIsoDate(new Date(today.getTime() + Math.max(7, curDay + 2) * 86400000))
  const dueDt = new Date(`${resolvedDueIso}T00:00:00`)
  const bufferDays = Math.round((dueDt.getTime() - finishDt.getTime()) / 86400000)

  const activeDayCount = Math.max(1, dayEntries.size)
  const avgDailyUnits = Math.max(1, Math.round(cumUnits / activeDayCount))

  const firstDays: LiveForecastPreviewDay[] = Array.from(dayEntries.values())
    .slice(0, 3)
    .map((e) => {
      const combined =
        e.firstTitle === e.lastTitle
          ? e.firstTitle
          : `${e.firstTitle.slice(0, 14)} → ${e.lastTitle.slice(0, 14)}`
      return {
        dateIso: e.dateIso,
        dateLabel: formatDateWithWeekday(e.dateIso, locale),
        chapterTitle: combined.length > 28 ? `${combined.slice(0, 27)}…` : combined,
        sliceLabel:
          (planningUnit || 'pages').toLowerCase() === 'hours'
            ? formatDurationHuman(e.hours, locale)
            : formatUnitSliceHuman(e.fromU, e.toU, planningUnit, locale),
        hoursLabel: formatDurationHuman(e.hours, locale),
      }
    })

  return {
    projectedFinishIso,
    projectedFinishLabel: formatDateShort(projectedFinishIso, locale),
    targetDueIso: resolvedDueIso,
    targetDueLabel: formatDateShort(resolvedDueIso, locale),
    weeklyHours,
    activeDaysSummary,
    bufferDays,
    isComfortable: bufferDays >= 0,
    avgDailyUnits,
    firstDays,
  }
}

export function parseSyllabusLines(
  raw: string,
  unitsPerHour: number,
  chainSequential: boolean,
  locale: Locale = 'en',
): PlanTemplateChapter[] {
  const speed = Math.max(0.25, unitsPerHour || 15)
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  let currentGroup = locale === 'ru' ? 'Часть 1' : locale === 'ko' ? '파트 1' : 'Part 1'
  const out: PlanTemplateChapter[] = []

  const headerRe =
    /^(?:#+\s*|part\s+[ivx0-9]+|section\s+\d+|часть\s+[ivx0-9]+|раздел\s+\d+|파트\s*\d+|단원\s*\d+|제\s*\d+\s*부)/i
  const prefixRangeRe =
    /(?:[-—–:|·(\s])\s*(?:p\.?|pp\.?|pg\.?|pages?|стр\.?)\s*(\d+)\s*[-–—~]\s*(\d+)\)?\s*$/i
  const suffixRangeRe =
    /(?:[-—–:|·(])\s*(\d+)\s*[-–~]\s*(\d+)\s*(?:p\.?|pp\.?|pg\.?|pages?|стр\.?|страниц[аы]?|쪽|페이지)\)?\s*$/i
  const explicitHourRe =
    /(?:[-—–:|·(\s])\s*(\d+(?:[.,]\d+)?)\s*(?:h\.?|hr\.?|hrs\.?|hours?|ч\.?|час|часа|часов|시간)\)?\s*$/i
  const explicitUnitRe =
    /(?:[-—–:|·(\s])\s*(\d+(?:[.,]\d+)?)\s*(?:p\.?|pp\.?|pg\.?|pages?|prob\.?|problems?|lec\.?|lectures?|стр\.?|страниц[аы]?|лекц\.?|зан\.?|задач[аи]?|문항|문제|강|쪽|페이지)\)?\s*$/i
  const trailingNumRe = /(?:[-—–:|·]|\()\s*(\d+(?:[.,]\d+)?)\)?\s*$/

  for (const line of lines) {
    const hasMetric =
      prefixRangeRe.test(line) ||
      suffixRangeRe.test(line) ||
      explicitHourRe.test(line) ||
      explicitUnitRe.test(line) ||
      trailingNumRe.test(line)
    if ((line.startsWith('#') || headerRe.test(line)) && !hasMetric) {
      currentGroup = line.replace(/^#+\s*/, '').replace(/[:·\-–—]\s*$/, '').trim() || currentGroup
      continue
    }

    const clean = line.replace(/^[-*•]\s*/, '').trim()
    if (!clean) continue

    let unitSize = 0
    let normHours = 0
    let title = clean

    const prefRange = clean.match(prefixRangeRe)
    const sufRange = !prefRange ? clean.match(suffixRangeRe) : null
    const rangeMatch = prefRange || sufRange
    const hourMatch = !rangeMatch ? clean.match(explicitHourRe) : null
    const unitMatch = !rangeMatch && !hourMatch ? clean.match(explicitUnitRe) : null
    const bareMatch = !rangeMatch && !hourMatch && !unitMatch ? clean.match(trailingNumRe) : null

    if (rangeMatch && rangeMatch.index !== undefined) {
      const startP = parseInt(rangeMatch[1], 10)
      const endP = parseInt(rangeMatch[2], 10)
      unitSize = endP >= startP ? Math.max(1, endP - startP + 1) : Math.max(1, endP || 20)
      normHours = Math.max(0.5, Math.round((unitSize / speed) * 10) / 10)
      title = clean.slice(0, rangeMatch.index).replace(/[-—–:|·(\s]+$/, '').trim()
    } else if (hourMatch && hourMatch.index !== undefined) {
      normHours = Math.max(0.5, parseFloat(hourMatch[1].replace(',', '.')) || 1.5)
      unitSize = Math.max(1, Math.round(normHours * speed * 10) / 10)
      title = clean.slice(0, hourMatch.index).replace(/[-—–:|·(\s]+$/, '').trim()
    } else if (unitMatch && unitMatch.index !== undefined) {
      unitSize = Math.max(1, parseFloat(unitMatch[1].replace(',', '.')) || 20)
      normHours = Math.max(0.5, Math.round((unitSize / speed) * 10) / 10)
      title = clean.slice(0, unitMatch.index).replace(/[-—–:|·(\s]+$/, '').trim()
    } else if (bareMatch && bareMatch.index !== undefined) {
      unitSize = Math.max(1, parseFloat(bareMatch[1].replace(',', '.')) || 20)
      normHours = Math.max(0.5, Math.round((unitSize / speed) * 10) / 10)
      title = clean.slice(0, bareMatch.index).replace(/[-—–:|·(\s]+$/, '').trim()
    } else {
      unitSize = Math.max(1, Math.round(speed * 1.5))
      normHours = 1.5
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
