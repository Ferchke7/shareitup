import React, { useEffect, useRef, useState } from 'react'
import {
  Plus,
  UserPlus,
  CheckCircle2,
  CircleDot,
  Lock,
  Calendar,
  Clock,
  Flag,
  RefreshCw,
  FileText,
  History,
  Download,
  ArrowLeft,
  Users,
  Briefcase,
  FolderOpen,
  Check,
  Loader2,
  Pencil,
  SlidersHorizontal,
  Trash2,
  Shield,
  CalendarClock,
  Activity,
  BookOpen,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { api, BundleStep, CalendarSettings, Note, ScheduleResult, TrackEvent, TrackItem, TrackSnapshot } from '../lib/api'
import { Locale, useI18n } from '../i18n'
import {
  fmtUnitNum,
  formatDateShort,
  formatDurationHuman,
  formatHoursChip,
  formatUnitSliceHuman,
  toLocalIsoDate,
  unitShort,
} from '../lib/apsHuman'
import { Avatar, Badge, Kbd, Modal, ProgressBar } from '../components/UI'
import { OutlineEditor } from '../components/OutlineEditor'
import { BlueprintImporterModal } from '../components/BlueprintImporterModal'

type Tab = 'today' | 'items' | 'docs' | 'schedule' | 'freetime' | 'pace' | 'participants' | 'history'

function addDaysISO(base: string, days: number): string {
  const d = base ? new Date(base + 'T00:00:00Z') : new Date()
  if (Number.isNaN(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const WEEK_DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const WEEK_DAY_LABELS: Record<string, Record<Locale, string>> = {
  mon: { ko: '월', en: 'Mon', ru: 'Пн' },
  tue: { ko: '화', en: 'Tue', ru: 'Вт' },
  wed: { ko: '수', en: 'Wed', ru: 'Ср' },
  thu: { ko: '목', en: 'Thu', ru: 'Чт' },
  fri: { ko: '금', en: 'Fri', ru: 'Пт' },
  sat: { ko: '토', en: 'Sat', ru: 'Сб' },
  sun: { ko: '일', en: 'Sun', ru: 'Вс' },
}

export function TrackDetailPage({
  trackId,
  teamId,
  currentUserId,
  userName,
  initialItemId,
  initialNoteId,
  initialFocusItemId,
  initialSubTab,
  navNonce,
  refreshSignal,
  onBack,
  onWorkspaceChanged,
}: {
  trackId: string
  teamId: string
  currentUserId?: string
  userName?: string
  initialItemId?: string
  initialNoteId?: string
  initialFocusItemId?: string
  initialSubTab?: Tab
  navNonce?: number
  refreshSignal?: number
  onBack: () => void
  onWorkspaceChanged?: () => void
}) {
  const { t, locale } = useI18n()
  const [tab, setTab] = useState<Tab>(initialSubTab || 'schedule')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedMobileDayIso, setSelectedMobileDayIso] = useState('')
  const [autoStartFocusTimer, setAutoStartFocusTimer] = useState(false)
  const [modeFilter, setModeFilter] = useState<'all' | 'shared_progress' | 'assigned_task'>('all')
  const [docFilter, setDocFilter] = useState<'all' | 'items' | 'track'>('all')
  const [eventCatFilter, setEventCatFilter] = useState<string>('all')
  const [eventActorFilter, setEventActorFilter] = useState<string>('all')

  const [snap, setSnap] = useState<TrackSnapshot | null>(null)
  const [sched, setSched] = useState<ScheduleResult | null>(null)
  const [trackDocs, setTrackDocs] = useState<Note[]>([])
  const [calendar, setCalendar] = useState<CalendarSettings | null>(null)

  // Drill-down views: Subject Workspace OR Full Outline Note Editor
  const [openSubjectId, setOpenSubjectId] = useState<string | null>(null)
  const [openNote, setOpenNote] = useState<Note | null>(null)
  const [quickPct, setQuickPct] = useState<number | null>(null)
  const [quickSaveState, setQuickSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const quickSaveTimerRef = useRef<number | null>(null)

  // Modals
  const [editItem, setEditItem] = useState<TrackItem | null>(null)
  const [editPlanItem, setEditPlanItem] = useState<TrackItem | null>(null)
  const [showEditTrack, setShowEditTrack] = useState(false)
  const [showMyPlan, setShowMyPlan] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [showBlueprint, setShowBlueprint] = useState(false)
  const [showInvite, setShowInvite] = useState(false)
  const [showNewDoc, setShowNewDoc] = useState<{ itemId?: string; itemTitle?: string } | null>(null)

  // Edit Track / Deadline form
  const [trTitleEdit, setTrTitleEdit] = useState('')
  const [trDescEdit, setTrDescEdit] = useState('')
  const [trDueEdit, setTrDueEdit] = useState('')
  const [trKindEdit, setTrKindEdit] = useState<'together' | 'individual' | 'tasks'>('together')
  const [trUnitEdit, setTrUnitEdit] = useState<'hours' | 'pages' | 'lectures' | 'problems'>('pages')

  // Edit Item Plan form
  const [ipTitle, setIpTitle] = useState('')
  const [ipGroup, setIpGroup] = useState('')
  const [ipUnits, setIpUnits] = useState('2')
  const [ipHours, setIpHours] = useState('2')
  const [ipPriority, setIpPriority] = useState(2)
  const [ipStart, setIpStart] = useState('')
  const [ipDue, setIpDue] = useState('')
  const [ipDep, setIpDep] = useState('')

  // Flexible Personal Plan (Calendar) form
  const [calDraft, setCalDraft] = useState<CalendarSettings | null>(null)
  const [dayOffDate, setDayOffDate] = useState('')
  const [dayOffHours, setDayOffHours] = useState('0')
  const [dayOffReason, setDayOffReason] = useState('')
  const [planSaving, setPlanSaving] = useState(false)
  const [pendingQuickFix, setPendingQuickFix] = useState<{
    kind: string
    label: string
    value: string
    scope: string
    summary: string
    daysOff?: { date: string; available_hours: number; reason: string }[]
  } | null>(null)
  const [applyingQuickFix, setApplyingQuickFix] = useState(false)

  // Live 25m Focus Timer for Today's Focus Cockpit
  const [focusItemId, setFocusItemId] = useState<string | null>(null)
  const [focusSeconds, setFocusSeconds] = useState(25 * 60)

  useEffect(() => {
    if (!focusItemId) return
    const timer = window.setInterval(() => {
      setFocusSeconds((s) => (s > 0 ? s - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [focusItemId])

  // Add item form
  const [newTitle, setNewTitle] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newGroup, setNewGroup] = useState('1. Fundamentals')
  const [newMode, setNewMode] = useState<'shared_progress' | 'assigned_task'>('shared_progress')
  const [newAssigneeId, setNewAssigneeId] = useState('')
  const [newPriority, setNewPriority] = useState(2)
  const [newUnits, setNewUnits] = useState('3')
  const [newHours, setNewHours] = useState('3')
  const [newStart, setNewStart] = useState('')
  const [newDue, setNewDue] = useState('')
  const [newDep, setNewDep] = useState('')

  // Update progress form
  const [pct, setPct] = useState(0)
  const [actualHrs, setActualHrs] = useState('')
  const [comment, setComment] = useState('')
  const [bundle, setBundle] = useState<BundleStep[]>([])
  const [attachedNoteId, setAttachedNoteId] = useState('')

  // New Doc form
  const [docTitle, setDocTitle] = useState('')
  const [docVis, setDocVis] = useState<'track' | 'team' | 'private'>('track')

  // Invite form
  const [invEmail, setInvEmail] = useState('')
  const [invRole, setInvRole] = useState<'admin' | 'editor' | 'guest'>('editor')
  const [invMsg, setInvMsg] = useState('')

  const load = async () => {
    const [s, sc, docs, cal] = await Promise.all([
      api.trackSnapshot(trackId),
      api.schedule(trackId).catch(() => null),
      api.notes('', { trackId }).catch(() => []),
      api.calendar().catch(() => null),
    ])
    setSnap(s)
    setSched(sc)
    setTrackDocs(docs)
    if (cal) setCalendar(cal)
    if (s.track.kind === 'tasks') setNewMode('assigned_task')
  }

  useEffect(() => {
    setOpenSubjectId(initialItemId || null)
    if (!initialFocusItemId && !initialNoteId) {
      setOpenNote(null)
    }
    setQuickPct(null)
    setWeekOffset(0)
    if (initialSubTab) setTab(initialSubTab)
    load().then(async () => {
      if (initialNoteId) {
        api.getNote(initialNoteId).then(setOpenNote).catch(() => {})
      }
    })
  }, [trackId, initialItemId, initialNoteId, initialSubTab, navNonce])

  // Open or auto-create chapter note in Split Focus Mode when requested from Today / Sidebar
  const handledFocusRef = useRef<string>('')
  useEffect(() => {
    if (!initialFocusItemId || !snap) return
    const key = `${trackId}:${initialFocusItemId}:${navNonce ?? 0}`
    if (handledFocusRef.current === key) return
    handledFocusRef.current = key
    const targetIt = snap.items.find((x) => x.id === initialFocusItemId)
    if (!targetIt) return
    const existing = trackDocs.find((d) => d.item_id === targetIt.id)
    setAutoStartFocusTimer(true)
    if (existing) {
      api.getNote(existing.id).then(setOpenNote).catch(() => {})
    } else if (snap.my_role !== 'guest' && snap.my_role !== 'observer') {
      api
        .createNote({
          team_id: snap.track.team_id || teamId,
          track_id: trackId,
          item_id: targetIt.id,
          item_title: targetIt.title,
          collection: snap.track.title,
          title: targetIt.title,
          visibility: 'track',
          markdown: `## ${targetIt.title}\n\n${t('focusNoteStarterBullets')}\n`,
          commit_message: `${targetIt.title}`,
        })
        .then((created) => {
          setTrackDocs((prev) => [created, ...prev])
          setOpenNote(created)
          onWorkspaceChanged?.()
        })
        .catch(() => {})
    }
  }, [initialFocusItemId, navNonce, snap, trackDocs, trackId, teamId])

  useEffect(() => {
    if (refreshSignal && refreshSignal > 0) {
      load()
    }
  }, [refreshSignal])

  useEffect(() => {
    setQuickPct(null)
    setQuickSaveState('idle')
    if (quickSaveTimerRef.current) {
      window.clearTimeout(quickSaveTimerRef.current)
      quickSaveTimerRef.current = null
    }
  }, [openSubjectId])

  if (!snap) return <div className="p-8 text-sm text-[var(--text-tertiary)]">{t('loading')}</div>

  const TASK_STATUSES = [
    { value: 'todo', label: t('todoStatus'), tone: 'neutral' as const },
    { value: 'in_progress', label: t('inProgressStatus'), tone: 'accent' as const },
    { value: 'in_review', label: t('inReviewStatus'), tone: 'purple' as const },
    { value: 'done', label: t('doneStatus'), tone: 'success' as const },
  ]

  const myRole = snap.my_role || (snap.track.owner_id === currentUserId ? 'owner' : 'editor')
  const isAdmin = myRole === 'owner' || myRole === 'admin'
  const isGuest = myRole === 'guest' || myRole === 'observer'
  const canEdit = !isGuest

  const roleLabel = (r: string) => {
    if (r === 'owner') return t('roleOwner')
    if (r === 'admin') return t('roleAdmin')
    if (r === 'guest' || r === 'observer') return t('roleGuest')
    return t('roleEditor')
  }

  const schedByItem = Object.fromEntries((sched?.items || []).map((x) => [x.item_id, x]))
  const rawUnit = snap.track.planning_unit || 'hours'
  const unitLabel = rawUnit === 'pages' ? t('unitPages') : rawUnit === 'lectures' ? t('unitLectures') : rawUnit === 'problems' ? t('unitProblems') : t('unitHours')
  const openSubject = openSubjectId ? snap.items.find((i) => i.id === openSubjectId) || null : null

  const openEditTrackModal = () => {
    setTrTitleEdit(snap.track.title)
    setTrDescEdit(snap.track.description || '')
    setTrDueEdit(snap.track.due_date || '')
    setTrKindEdit(snap.track.kind)
    setTrUnitEdit(snap.track.planning_unit)
    setShowEditTrack(true)
  }

  const saveTrackPlan = async (e: React.FormEvent) => {
    e.preventDefault()
    await api.updateTrack(trackId, {
      title: trTitleEdit,
      description: trDescEdit,
      due_date: trDueEdit,
      kind: trKindEdit,
      planning_unit: trUnitEdit,
    })
    setShowEditTrack(false)
    await load()
    onWorkspaceChanged?.()
  }

  const openItemPlanModal = (it: TrackItem) => {
    setEditPlanItem(it)
    setIpTitle(it.title)
    setIpGroup(it.group_name)
    setIpUnits(String(it.unit_size || 2))
    setIpHours(String(it.norm_hours || 2))
    setIpPriority(it.priority || 2)
    setIpStart(it.planned_start || '')
    setIpDue(it.due_date || '')
    setIpDep(it.depends_on?.[0] || '')
  }

  const saveItemPlan = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editPlanItem) return
    await api.patchItem(trackId, editPlanItem.id, {
      title: ipTitle,
      group_name: ipGroup,
      unit_size: parseFloat(ipUnits) || 1,
      norm_hours: parseFloat(ipHours) || 1,
      priority: ipPriority,
      planned_start: ipStart,
      due_date: ipDue,
      depends_on: ipDep ? [ipDep] : [],
    })
    setEditPlanItem(null)
    await load()
    onWorkspaceChanged?.()
  }

  const handleDeleteItem = async (itemId: string) => {
    if (!window.confirm(t('confirmDeleteItem'))) return
    await api.deleteItem(trackId, itemId)
    setEditPlanItem(null)
    if (openSubjectId === itemId) setOpenSubjectId(null)
    await load()
    onWorkspaceChanged?.()
  }

  const openMyPlanModal = () => {
    const base: CalendarSettings = calendar
      ? {
          ...calendar,
          weekly_hours: { ...calendar.weekly_hours },
          days_off: [...(calendar.days_off || [])],
        }
      : {
          weekly_hours: { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 4, sun: 0 },
          wip_limit: 2,
          safety_buffer_pct: 15,
          pace_factor: 1.0,
          auto_replan: true,
          days_off: [],
        }
    setCalDraft(base)
    setTrDueEdit(snap.track.due_date || sched?.due_date || '')
    setDayOffDate('')
    setDayOffHours('0')
    setDayOffReason('')
    setShowMyPlan(true)
  }

  const saveMyPlan = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!calDraft) return
    setPlanSaving(true)
    try {
      const saved = await api.saveCalendar(calDraft)
      setCalendar(saved)
      if (canEdit && trDueEdit !== (snap.track.due_date || '')) {
        await api.updateTrack(trackId, { due_date: trDueEdit })
      }
      setShowMyPlan(false)
      await load()
    } finally {
      setPlanSaving(false)
    }
  }

  const applyQuickFix = (qf: { kind: string; label: string; value: string }) => {
    if (qf.kind === 'extend_deadline') {
      if (!canEdit || !qf.value) {
        openMyPlanModal()
        return
      }
      setPendingQuickFix({
        ...qf,
        scope: t('qfProjectScope'),
        summary: `${t('qfExtendSummary')} ${qf.value}`,
      })
      return
    }
    if (qf.kind === 'add_hours' && calendar) {
      const extra = parseFloat(qf.value) || 2
      const nextDaysOff = [...(calendar.days_off || [])]
      const today = new Date()
      const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
      const addedDates: string[] = []
      let left = extra
      for (let i = 0; i < 14 && left > 0.05; i++) {
        const d = new Date(today)
        d.setDate(today.getDate() + i)
        const key = dayKeys[d.getDay()]
        const base = calendar.weekly_hours[key] || 0
        if (base <= 0) continue
        const iso = toLocalIsoDate(d)
        const add = Math.min(1, Math.round(left * 2) / 2)
        const existingIdx = nextDaysOff.findIndex((o) => o.date === iso)
        const nextHrs = (existingIdx >= 0 ? nextDaysOff[existingIdx].available_hours : base) + add
        if (existingIdx >= 0) {
          nextDaysOff[existingIdx] = { ...nextDaysOff[existingIdx], available_hours: nextHrs }
        } else {
          nextDaysOff.push({ date: iso, available_hours: nextHrs, reason: 'APS' })
        }
        addedDates.push(`${iso} (+${formatHoursChip(add, locale)})`)
        left -= add
      }
      setPendingQuickFix({
        ...qf,
        scope: t('qfPersonalScope'),
        summary: `${t('qfAddHoursSummary')} ${addedDates.join(', ')}`,
        daysOff: nextDaysOff,
      })
      return
    }
    if (qf.kind === 'defer_flexible') {
      const dueIso = (snap.track.due_date || sched?.due_date || '').slice(0, 10)
      const uncompleted = snap.items.filter(
        (x) => x.my_percent < 100 && (!dueIso || !x.planned_start || x.planned_start.slice(0, 10) <= dueIso),
      )
      const uncompletedIds = new Set(uncompleted.map((x) => x.id))
      const blockedAsPrereq = new Set<string>()
      for (const it of uncompleted) {
        for (const dep of it.depends_on || []) {
          if (uncompletedIds.has(dep)) blockedAsPrereq.add(dep)
        }
      }
      const leafCandidates = uncompleted.filter((x) => !blockedAsPrereq.has(x.id))
      const pool = leafCandidates.length > 0 ? leafCandidates : uncompleted
      const idxMap = new Map(snap.items.map((x, idx) => [x.id, idx]))
      const flexTarget = [...pool].sort((a, b) => {
        const prioDiff = (b.priority || 2) - (a.priority || 2)
        if (prioDiff !== 0) return prioDiff
        return (idxMap.get(b.id) || 0) - (idxMap.get(a.id) || 0)
      })[0]
      if (flexTarget && canEdit) {
        const deferStart = addDaysISO(dueIso, 1)
        void api
          .patchItem(trackId, flexTarget.id, { priority: 3, planned_start: deferStart })
          .then(() => load())
        return
      }
    }
    openMyPlanModal()
  }

  const confirmQuickFix = async () => {
    if (!pendingQuickFix || applyingQuickFix) return
    setApplyingQuickFix(true)
    try {
      if (pendingQuickFix.kind === 'extend_deadline' && canEdit && pendingQuickFix.value) {
        await api.updateTrack(trackId, { due_date: pendingQuickFix.value })
      } else if (pendingQuickFix.kind === 'add_hours' && calendar && pendingQuickFix.daysOff) {
        await api.saveCalendar({
          ...calendar,
          days_off: pendingQuickFix.daysOff,
        })
      }
      setPendingQuickFix(null)
      await load()
      onWorkspaceChanged?.()
    } finally {
      setApplyingQuickFix(false)
    }
  }

  const handleChangeParticipantRole = async (userId: string, role: string) => {
    await api.updateParticipantRole(trackId, userId, role)
    await load()
  }

  const handleRemoveParticipant = async (userId: string, name: string) => {
    if (!window.confirm(`${t('confirmRemoveMember')} (${name})`)) return
    await api.removeParticipant(trackId, userId)
    await load()
  }

  const openNoteById = async (id: string) => {
    const full = await api.getNote(id)
    setOpenNote(full)
  }

  const openProgress = (it: TrackItem) => {
    setEditItem(it)
    setPct(it.my_percent)
    setActualHrs('')
    setComment('')
    setBundle(it.study_bundle?.length ? it.study_bundle.map((b) => ({ ...b })) : [])
    const firstItemDoc = trackDocs.find((d) => d.item_id === it.id)
    setAttachedNoteId(firstItemDoc?.id || '')
  }

  const toggleBundleStep = (idx: number) => {
    const next = bundle.map((b, i) => (i === idx ? { ...b, done: !b.done } : b))
    setBundle(next)
    const sum = next.reduce((acc, b) => acc + (b.done ? b.weight : 0), 0)
    setPct(Math.min(100, sum))
  }

  const saveProgress = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editItem) return
    const docObj = trackDocs.find((d) => d.id === attachedNoteId)
    await api.updateProgress(trackId, editItem.id, {
      percent: pct,
      actual_hours: parseFloat(actualHrs) || 0,
      comment,
      note_id: docObj?.id || '',
      note_title: docObj?.title || '',
      revision_num: docObj?.latest_rev_num || 0,
      study_bundle: bundle,
    })
    setEditItem(null)
    await load()
    onWorkspaceChanged?.()
  }

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault()
    const assignee = snap.participants.find((p) => p.user_id === newAssigneeId)
    await api.createItem(trackId, {
      title: newTitle,
      description: newDesc,
      group_name: newGroup,
      item_mode: newMode,
      assignee_id: assignee?.user_id || '',
      assignee_name: assignee?.user_name || '',
      priority: newPriority,
      unit_size: parseFloat(newUnits) || 2,
      norm_hours: parseFloat(newHours) || 2,
      planned_start: newStart,
      due_date: newDue,
      depends_on: newDep ? [newDep] : [],
    })
    setNewTitle('')
    setNewDesc('')
    setNewDep('')
    setNewStart('')
    setNewDue('')
    setNewAssigneeId('')
    setShowAdd(false)
    await load()
    onWorkspaceChanged?.()
  }

  const createProjectDoc = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetItemId = showNewDoc?.itemId || ''
    const targetItemTitle = showNewDoc?.itemTitle || ''
    const created = await api.createNote({
      team_id: snap.track.team_id || teamId,
      track_id: trackId,
      item_id: targetItemId,
      item_title: targetItemTitle,
      collection: snap.track.title,
      title: docTitle,
      visibility: docVis,
      markdown: `## Notes: ${docTitle}\n\n${targetItemTitle ? `Related subject: **${targetItemTitle}**\n\n` : ''}- [ ] Summary & key takeaways\n- [ ] Examples / code snippets\n- [ ] Questions for the team\n`,
      commit_message: targetItemTitle ? `Created doc for "${targetItemTitle}"` : `Created track doc`,
    })
    setDocTitle('')
    setShowNewDoc(null)
    await load()
    setOpenNote(created)
  }

  const handleAssign = async (itemId: string, userId: string) => {
    const p = snap.participants.find((x) => x.user_id === userId)
    const nextStatus = p ? 'in_progress' : 'todo'
    setSnap((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId
                ? { ...it, assignee_id: p?.user_id || '', assignee_name: p?.user_name || '', task_status: nextStatus }
                : it
            ),
          }
        : prev
    )
    await api.patchItem(trackId, itemId, {
      assignee_id: p?.user_id || '',
      assignee_name: p?.user_name || '',
      task_status: nextStatus,
    })
  }

  const handleStatus = async (itemId: string, status: string) => {
    setSnap((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) => (it.id === itemId ? { ...it, task_status: status } : it)),
          }
        : prev
    )
    await api.patchItem(trackId, itemId, { task_status: status })
  }

  const handleClaim = async (itemId: string) => {
    setSnap((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId
                ? { ...it, assignee_id: currentUserId || it.assignee_id, assignee_name: userName || 'Me', task_status: 'in_progress' }
                : it
            ),
          }
        : prev
    )
    await api.claimTask(trackId, itemId, 'in_progress')
  }

  const instantSaveSubjectProgress = async (it: TrackItem, nextPct: number, nextBundle?: BundleStep[], msg?: string) => {
    // Optimistic 0ms UI update — user feels zero lag while DB + APS sync quietly in background
    setSnap((prev) => {
      if (!prev) return prev
      const nextItems = prev.items.map((x) =>
        x.id === it.id
          ? {
              ...x,
              my_percent: nextPct,
              study_bundle: nextBundle ?? x.study_bundle,
              team_percents: currentUserId ? { ...x.team_percents, [currentUserId]: nextPct } : x.team_percents,
            }
          : x
      )
      const avg = nextItems.length ? Math.round(nextItems.reduce((a, b) => a + b.my_percent, 0) / nextItems.length) : 0
      return { ...prev, track: { ...prev.track, my_progress: avg }, items: nextItems }
    })
    setQuickSaveState('saving')
    try {
      await api.updateProgress(trackId, it.id, {
        percent: nextPct,
        comment: msg || '',
        study_bundle: nextBundle ?? it.study_bundle,
      })
      // Only refresh schedule quietly instead of reloading all 4 endpoints!
      api.schedule(trackId).then(setSched).catch(() => {})
      setQuickPct(null)
      setQuickSaveState('saved')
      window.setTimeout(() => setQuickSaveState('idle'), 1600)
    } catch {
      setQuickSaveState('idle')
      void load()
    }
  }

  const handleInstantBundleToggle = (it: TrackItem, idx: number) => {
    const nextBundle = (it.study_bundle || []).map((b, i) => (i === idx ? { ...b, done: !b.done } : b))
    const sum = Math.min(100, nextBundle.reduce((acc, b) => acc + (b.done ? b.weight : 0), 0))
    const toggled = nextBundle[idx]
    setQuickPct(sum)
    void instantSaveSubjectProgress(
      it,
      sum,
      nextBundle,
      `${toggled.done ? 'Completed' : 'Unchecked'}: ${toggled.label}`
    )
  }

  const handleInstantSliderChange = (it: TrackItem, val: number) => {
    setQuickPct(val)
    setQuickSaveState('saving')
    if (quickSaveTimerRef.current) window.clearTimeout(quickSaveTimerRef.current)
    quickSaveTimerRef.current = window.setTimeout(() => {
      void instantSaveSubjectProgress(it, val)
    }, 800)
  }

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    await api.inviteToTrack(trackId, invEmail, invMsg, invRole)
    setInvEmail('')
    setInvMsg('')
    setInvRole('editor')
    setShowInvite(false)
    await load()
  }

  const openOrCreateChapterNote = async (it: TrackItem, startTimer = false) => {
    setAutoStartFocusTimer(startTimer)
    const existing = trackDocs.find((d) => d.item_id === it.id)
    if (existing) {
      const full = await api.getNote(existing.id)
      setOpenNote(full)
      return
    }
    if (!canEdit) return
    const created = await api.createNote({
      team_id: snap.track.team_id || teamId,
      track_id: trackId,
      item_id: it.id,
      item_title: it.title,
      collection: snap.track.title,
      title: it.title,
      visibility: 'track',
      markdown: `## ${it.title}\n\n${t('focusNoteStarterBullets')}\n`,
      commit_message: `${it.title}`,
    })
    setTrackDocs((prev) => [created, ...prev])
    setOpenNote(created)
    onWorkspaceChanged?.()
  }

  const adjustSingleWeekdayHours = async (dayKey: string, dateIso?: string) => {
    if (!calendar) return
    const existingOverride = dateIso ? calendar.days_off?.find((o) => o.date === dateIso) : undefined
    const cur = existingOverride !== undefined ? Number(existingOverride.available_hours) || 0 : Number(calendar.weekly_hours[dayKey]) || 0
    const nextVal = cur >= 3.5 ? 0 : Math.round((cur + 0.5) * 2) / 2
    const cleanedDaysOff = dateIso ? (calendar.days_off || []).filter((o) => o.date !== dateIso) : calendar.days_off || []
    const nextCal: CalendarSettings = {
      ...calendar,
      weekly_hours: { ...calendar.weekly_hours, [dayKey]: nextVal },
      days_off: cleanedDaysOff,
    }
    setCalendar(nextCal)
    const saved = await api.saveCalendar(nextCal)
    setCalendar(saved)
    const freshSched = await api.schedule(trackId).catch(() => null)
    if (freshSched) setSched(freshSched)
    onWorkspaceChanged?.()
  }

  // FULL SPLIT FOCUS EDITOR VIEW (Obsidian Markdown Editor + Right Focus & Page Companion Drawer)
  if (openNote) {
    const linkedIt = openNote.item_id ? snap.items.find((i) => i.id === openNote.item_id) : openSubject
    const linkedSched = linkedIt ? schedByItem[linkedIt.id] : undefined
    const linkedFocus = linkedIt ? sched?.todays_focus.find((f) => f.item_id === linkedIt.id) : undefined
    return (
      <OutlineEditor
        note={openNote}
        currentUserName={userName}
        readOnly={isGuest}
        breadcrumb={linkedIt ? `${snap.track.title}  /  ${linkedIt.group_name ? `${linkedIt.group_name}  /  ` : ''}${linkedIt.title}` : `${snap.track.title}  /  ${t('notes')}`}
        onBack={() => {
          setOpenNote(null)
          setAutoStartFocusTimer(false)
          load()
        }}
        onOpenNote={(id) => openNoteById(id)}
        onSaved={(updated) => {
          setOpenNote(updated)
          setTrackDocs((prev) => prev.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)))
        }}
        linkedItemProgress={
          linkedIt
            ? {
                trackId,
                itemId: linkedIt.id,
                itemTitle: linkedIt.title,
                currentPercent: linkedIt.my_percent,
                unitSize: linkedIt.unit_size || linkedIt.norm_hours,
                bookStartUnit: linkedSched?.book_start_unit,
                bookEndUnit: linkedSched?.book_end_unit,
                todayTargetUnit: linkedFocus?.book_target_unit || linkedSched?.book_end_unit,
                planningUnit: snap.track.planning_unit,
                autoStartTimer: autoStartFocusTimer,
                onProgressUpdated: () => {
                  load()
                  onWorkspaceChanged?.()
                },
              }
            : undefined
        }
      />
    )
  }

  // SUBJECT / ITEM WORKSPACE VIEW (drill-down into a specific Subject or Jira Task!)
  if (openSubject) {
    const subDocs = trackDocs.filter((d) => d.item_id === openSubject.id)
    const isTask = openSubject.item_mode === 'assigned_task'
    return (
      <div className="flex flex-col h-full">
        <div className="h-12 md:h-[52px] px-4 md:px-6 border-b border-[var(--border-default)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <button onClick={() => setOpenSubjectId(null)} className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0">
              <ArrowLeft size={15} /> {snap.track.title}
            </button>
            <span className="text-[var(--text-tertiary)]">/</span>
            <span className="font-medium truncate">{openSubject.title}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canEdit ? (
              <>
                <button
                  onClick={() => {
                    const target = openSubject
                    setOpenSubjectId(null)
                    openItemPlanModal(target)
                  }}
                  className="h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--bg-hover)]"
                >
                  <CalendarClock size={13} /> <span className="hidden sm:inline">{t('editItemPlan')}</span>
                </button>
                <button
                  onClick={() => {
                    const target = openSubject
                    setOpenSubjectId(null)
                    openProgress(target)
                  }}
                  className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium hover:bg-[var(--bg-hover)]"
                >
                  {t('update')} ({openSubject.my_percent}%)
                </button>
                <button
                  onClick={() => setShowNewDoc({ itemId: openSubject.id, itemTitle: openSubject.title })}
                  className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> {t('newDocHere')}
                </button>
              </>
            ) : (
              <Badge tone="warning">
                <Lock size={11} className="mr-1" /> {t('guestReadOnly')}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 md:p-8">
          <div className="max-w-5xl mx-auto grid lg:grid-cols-[1fr_320px] gap-6 items-start">
            {/* Left: Subject details + Documents inside this subject */}
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge tone={isTask ? 'purple' : 'accent'}>
                    {isTask ? t('modeTask') : t('modeShared')}
                  </Badge>
                  <Badge tone="neutral">{openSubject.group_name}</Badge>
                  <Badge tone="neutral">{openSubject.unit_size} {unitLabel} (~{openSubject.norm_hours}h)</Badge>
                </div>
                <h1 className="text-2xl font-bold">{openSubject.title}</h1>
                {openSubject.description && <p className="text-sm text-[var(--text-secondary)]">{openSubject.description}</p>}
              </div>

              {/* Jira Controls when Assigned Task */}
              {isTask && (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[var(--text-tertiary)] font-medium">Status:</span>
                    <select
                      value={openSubject.task_status || 'todo'}
                      onChange={(e) => handleStatus(openSubject.id, e.target.value)}
                      className="h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-medium"
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[var(--text-tertiary)] font-medium">{t('assignee')}:</span>
                    <select
                      value={openSubject.assignee_id || ''}
                      onChange={(e) => handleAssign(openSubject.id, e.target.value)}
                      className="h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-medium"
                    >
                      <option value="">{t('unassigned')}</option>
                      {snap.participants.map((p) => (
                        <option key={p.user_id} value={p.user_id}>{p.user_name}</option>
                      ))}
                    </select>
                    {!openSubject.assignee_id && (
                      <button
                        onClick={() => handleClaim(openSubject.id)}
                        className="h-8 px-3 rounded-md bg-[var(--purple)] text-white text-xs font-medium"
                      >
                        {t('claimTask')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Documents inside this Subject */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <FolderOpen size={17} className="text-[var(--accent)]" /> {t('subjectDocs')} ({subDocs.length})
                  </h2>
                  <button
                    onClick={() => setShowNewDoc({ itemId: openSubject.id, itemTitle: openSubject.title })}
                    className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                  >
                    <Plus size={13} /> {t('newDocHere')}
                  </button>
                </div>

                {subDocs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)] p-8 text-center space-y-3">
                    <p className="text-sm text-[var(--text-secondary)]">
                      {t('noSubjectDocsYet')}
                    </p>
                    <button
                      onClick={() => setShowNewDoc({ itemId: openSubject.id, itemTitle: openSubject.title })}
                      className="h-9 px-4 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Plus size={14} /> {t('newDocHere')}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)]">
                    {subDocs.map((d) => (
                      <button
                        key={d.id}
                        onClick={() => openNoteById(d.id)}
                        className="w-full p-4 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] text-left"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <FileText size={17} className="text-[var(--accent)] mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">{d.title}</div>
                            <div className="flex items-center gap-2 text-xs text-[var(--text-tertiary)] mt-0.5 flex-wrap">
                              <Avatar name={d.author_name} size={16} />
                              <span>{d.author_name}</span>
                              {d.last_commit_msg && <span className="truncate max-w-[260px]">· “{d.last_commit_msg}”</span>}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-mono">
                            <span className="text-[var(--success)]">+{d.last_added}</span>{' '}
                            <span className="text-[var(--danger)]">-{d.last_removed}</span>
                          </span>
                          <Badge tone="neutral">rev #{d.latest_rev_num || 1}</Badge>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Individual 0-100% progress & Team progress on this Subject */}
            <div className="space-y-4">
              <div className="ui-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{t('myProgress')}</span>
                    {quickSaveState === 'saving' && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)]">
                        <Loader2 size={11} className="animate-spin text-[var(--accent)]" /> {t('saving')}
                      </span>
                    )}
                    {quickSaveState === 'saved' && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--success)] font-medium">
                        <Check size={11} /> {t('saved')}
                      </span>
                    )}
                  </div>
                  <span className="text-lg font-bold text-[var(--accent)]">{quickPct ?? openSubject.my_percent}%</span>
                </div>
                <ProgressBar
                  percent={quickPct ?? openSubject.my_percent}
                  color={(quickPct ?? openSubject.my_percent) === 100 ? 'var(--success)' : 'var(--accent)'}
                  height={8}
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  disabled={!canEdit}
                  value={quickPct ?? openSubject.my_percent}
                  onChange={(e) => canEdit && handleInstantSliderChange(openSubject, Number(e.target.value))}
                  className="w-full accent-[var(--accent)] cursor-pointer disabled:opacity-50"
                />
                {(openSubject.study_bundle || []).length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {(openSubject.study_bundle || []).map((st, idx) => (
                      <label
                        key={idx}
                        className={`flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] p-1.5 -mx-1.5 rounded-md ${canEdit ? 'hover:bg-[var(--bg-subtle)] cursor-pointer' : 'opacity-80'}`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={st.done}
                            onChange={() => canEdit && handleInstantBundleToggle(openSubject, idx)}
                            className="accent-[var(--accent)]"
                          />
                          <span className={st.done ? 'line-through text-[var(--text-tertiary)] truncate' : 'truncate'}>
                            {st.label}
                          </span>
                        </span>
                        <span className="text-[var(--text-tertiary)] shrink-0">{st.weight}%</span>
                      </label>
                    ))}
                  </div>
                )}
                {canEdit && (
                  <button
                    onClick={() => {
                      const target = openSubject
                      setOpenSubjectId(null)
                      openProgress(target)
                    }}
                    className="w-full h-9 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-xs font-medium"
                  >
                    {t('updateProgress')}
                  </button>
                )}
              </div>

              <div className="ui-card p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-tertiary)]">
                  {t('teamSubjectProgress')}
                </h3>
                {snap.participants.map((p) => {
                  const v = openSubject.team_percents[p.user_id] ?? 0
                  return (
                    <div key={p.user_id} className="flex items-center gap-2.5 text-xs">
                      <Avatar name={p.user_name} size={22} />
                      <span className="w-24 truncate font-medium">{p.user_name}</span>
                      <div className="flex-1">
                        <ProgressBar percent={v} color={v === 100 ? 'var(--success)' : 'var(--accent)'} />
                      </div>
                      <span className="w-8 text-right font-semibold">{v}%</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Modals rendered at bottom */}
        {showNewDoc && (
          <Modal title={t('newDocHere')} subtitle={showNewDoc.itemTitle || snap.track.title} onClose={() => setShowNewDoc(null)}>
            <form onSubmit={createProjectDoc} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('title')}</label>
                <input required value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder={t('untitled')} className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('accessLabel')}</label>
                <select value={docVis} onChange={(e) => setDocVis(e.target.value as 'track' | 'team' | 'private')} className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm">
                  <option value="track">{t('visTrack')}</option>
                  <option value="team">{t('visTeam')}</option>
                  <option value="private">{t('visPrivate')}</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewDoc(null)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">{t('cancel')}</button>
                <button className="h-9 px-4 rounded-lg ui-btn-primary text-white text-sm font-medium">{t('create')}</button>
              </div>
            </form>
          </Modal>
        )}
      </div>
    )
  }

  const filteredItems = snap.items.filter((it) => modeFilter === 'all' || it.item_mode === modeFilter)
  const filteredDocs = trackDocs.filter((d) =>
    docFilter === 'all' ? true : docFilter === 'items' ? !!d.item_id : !d.item_id
  )
  const trackEvents: TrackEvent[] = snap.events && snap.events.length > 0
    ? snap.events
    : snap.history.map((h) => ({
        id: h.id,
        track_id: h.track_id,
        actor_id: h.user_id,
        actor_name: h.user_name,
        category: 'progress',
        action: 'progress_updated',
        target_id: h.item_id,
        target_title: h.item_title,
        details: `${h.from_percent}% → ${h.to_percent}%${h.actual_hours > 0 ? ` · ${h.actual_hours}h` : ''}${h.comment ? ` · ${h.comment}` : ''}`,
        created_at: h.created_at,
      }))
  const filteredEvents = trackEvents.filter((ev) => {
    const catOk = eventCatFilter === 'all' || ev.category === eventCatFilter
    const actOk = eventActorFilter === 'all' || ev.actor_id === eventActorFilter || ev.actor_name === eventActorFilter
    return catOk && actOk
  })

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)]">
      {/* ShareItUp 3.0 Plan Header + Clean Sub-Tabs (matches Figma 6:68 & 9:97) */}
      <div className="px-4 sm:px-8 lg:px-14 pt-6 md:pt-8 border-b border-[var(--border-default)] bg-[var(--bg-canvas)] shrink-0">
        <div className="max-w-[1060px] mx-auto space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap text-[12.5px] text-[var(--text-tertiary)]">
                <span>
                  {sched && sched.total_units
                    ? `${fmtUnitNum(sched.completed_units)} / ${fmtUnitNum(sched.total_units)} ${unitShort(rawUnit, locale)} ${t('readOfTotalLabel')} (${snap.track.my_progress}%)`
                    : `${snap.items.length} ${t('items').toLowerCase()} (${snap.track.my_progress}%)`}
                </span>
                <span>·</span>
                <span>
                  {t('goalDateLabel')}{' '}
                  <b className="text-[var(--text-secondary)] font-medium">
                    {formatDateShort(snap.track.due_date || sched?.due_date, locale)}
                  </b>
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={openEditTrackModal}
                    className="text-[var(--accent-text)] hover:underline inline-flex items-center gap-0.5 font-medium"
                  >
                    <Pencil size={11} /> {t('changeLabel')}
                  </button>
                )}
                {isGuest && (
                  <Badge tone="warning">
                    <Lock size={11} className="mr-1" /> {t('guestReadOnly')}
                  </Badge>
                )}
              </div>
              <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] text-[var(--text-primary)] truncate">
                {t('planHeaderPrefix')} {snap.track.title}
              </h1>
            </div>

            {canEdit && (
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowBlueprint(true)}
                  className="h-9 px-3.5 rounded-[10px] bg-[var(--accent-soft)] hover:opacity-90 text-[var(--accent-text)] text-[12.5px] font-semibold inline-flex items-center gap-1.5"
                >
                  <span>{t('importTocBtn3')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowInvite(true)}
                  className="h-9 px-3.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5"
                >
                  <UserPlus size={14} />
                  <span>{t('shareWithTeamBtn3')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  title={t('addItem')}
                  className="h-9 w-9 rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] inline-flex items-center justify-center"
                >
                  <Plus size={15} />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-6 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
            {(
              [
                ['schedule', t('subTabDailySchedule')],
                ['items', `${t('subTabAllChapters')} (${snap.items.length})`],
                ['freetime', `${t('subTabMyFreeTime')} (${formatHoursChip(sched?.weekly_hours ?? 10, locale)})`],
                ['docs', `${t('tabMaterials')} (${trackDocs.length})`],
                ...(snap.participants.length > 1 || snap.track.kind !== 'individual'
                  ? ([
                      ['participants', `${t('tabTeam')} (${snap.participants.length})`],
                      ['pace', t('paceBoard')],
                      ['history', `${t('history')} (${trackEvents.length})`],
                    ] as [Tab, string][])
                  : ([['history', `${t('history')} (${trackEvents.length})`]] as [Tab, string][])),
              ] as [Tab, string][]
            ).map(([k, lbl]) => {
              const active = tab === k
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`pb-2.5 text-[13.5px] border-b-[2.5px] transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  {lbl}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 lg:px-14 py-6">
        <div className="max-w-[1060px] mx-auto">
        {/* TAB 0: TODAY */}
        {tab === 'today' && (() => {
          const focusList = sched?.todays_focus || []
          const topFocus = focusList[0]
          const topItem = topFocus ? snap.items.find((i) => i.id === topFocus.item_id) : undefined
          const topDoc = topItem ? trackDocs.find((d) => d.item_id === topItem.id) : trackDocs[0]
          const dateLocale = locale === 'ko' ? 'ko-KR' : locale === 'ru' ? 'ru-RU' : 'en-US'
          const todayStr = new Date().toLocaleDateString(dateLocale, { weekday: 'long', day: 'numeric', month: 'long' })
          const todayCap = sched?.today_available ?? 0
          return (
            <div className="max-w-[780px] mx-auto py-4 space-y-8">
              <div className="space-y-1.5">
                <h1 className="text-[32px] font-bold tracking-[-0.03em] text-[var(--text-primary)] leading-tight">
                  {t('today')}
                </h1>
                <p className="text-[14px] text-[var(--text-secondary)]">
                  <span className="capitalize">{todayStr}</span>
                  <span className="mx-2 text-[var(--text-tertiary)]">/</span>
                  <span>{todayCap > 0 ? `${todayCap} ${t('hoursToday')}` : t('dayOffHours')}</span>
                </p>
              </div>

              {topFocus && topItem ? (
                <div className="ui-card p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="text-[var(--accent-text)] font-medium">
                      {topItem.group_name || snap.track.title}
                      {topFocus.is_critical ? ` · ${t('criticalPath')}` : ''}
                    </span>
                    <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold">
                      {topFocus.unit_size && topFocus.target_unit
                        ? `${topFocus.from_unit ?? 0} → ${topFocus.target_unit} / ${topFocus.unit_size} ${unitLabel}`
                        : `${topFocus.from_percent}% → ${topFocus.target_percent}%`}{' '}
                      · ~{topFocus.hours_today}h
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                      {topFocus.title}
                    </h2>
                    {topItem.description && (
                      <p className="text-[14px] text-[var(--text-secondary)]">
                        {topItem.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 pt-1 flex-wrap">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateProgress(trackId, topItem.id, {
                            percent: topFocus.target_percent,
                            actual_hours: topFocus.hours_today,
                            comment: `APS daily slice → ${topFocus.target_percent}%`,
                          })
                          await load()
                        }}
                        className="h-9 px-4 rounded-lg ui-btn-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        {t('completeSliceBtn')} ({topFocus.target_percent}%)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openProgress(topItem)}
                      className="h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium"
                    >
                      {t('openTask')}
                    </button>
                    {topDoc && (
                      <button
                        type="button"
                        onClick={() => openNoteById(topDoc.id)}
                        className="text-[13px] font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 px-2"
                      >
                        {topDoc.title} ↗
                      </button>
                    )}
                  </div>
                </div>
              ) : snap.items.length === 0 ? (
                <div className="ui-card p-6 space-y-3">
                  <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {t('noItemsYet')}
                  </div>
                  <div className="flex items-center gap-2.5 pt-1 flex-wrap">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowBlueprint(true)}
                          className="h-9 px-4 rounded-lg ui-btn-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <BookOpen size={14} /> {t('importBlueprintBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAdd(true)}
                          className="h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium"
                        >
                          + {t('addItem')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-sidebar)] p-6 space-y-3">
                  <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {todayCap <= 0 ? t('noHoursTodayTitle') : t('allDoneTodayTitle')}
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    {todayCap <= 0 ? t('noHoursTodayDesc') : t('allDoneTodayDesc')}
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={openMyPlanModal}
                      className="h-9 px-4 rounded-lg bg-[var(--accent)] text-white text-xs font-semibold"
                    >
                      {t('configureCalendar')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('schedule')}
                      className="h-9 px-3 rounded-lg text-xs text-[var(--accent-text)] hover:bg-[var(--bg-hover)] font-medium"
                    >
                      {t('openSchedule')}
                    </button>
                  </div>
                </div>
              )}

              {/* Day Plan */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                    {t('dayPlan')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('schedule')}
                    className="text-[13px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    {t('fullPlan')}
                  </button>
                </div>
                <div className="border-t border-[var(--border-default)] divide-y divide-[var(--border-default)]">
                  {(focusList.length > 0 ? focusList : snap.items.slice(0, 5).map((it) => ({
                    item_id: it.id,
                    title: it.title,
                    from_percent: it.my_percent,
                    target_percent: 100,
                    hours_today: it.norm_hours,
                    is_critical: false,
                  }))).map((f, idx) => {
                    const it = snap.items.find((x) => x.id === f.item_id)
                    const done = (it?.my_percent ?? f.from_percent) >= 100
                    const inProg = !done && idx === 0
                    return (
                      <button
                        key={f.item_id}
                        type="button"
                        onClick={() => it && openProgress(it)}
                        className="w-full py-4 flex items-center gap-4 text-left hover:bg-[var(--bg-sidebar)]/60 -mx-2 px-2 rounded-lg transition-colors"
                      >
                        <span className="w-6 text-[13px] font-mono text-[var(--text-tertiary)] shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className={`flex-1 text-[14px] font-medium truncate ${done ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'}`}>
                          {f.title}
                        </span>
                        <span className={`w-24 text-[13px] shrink-0 ${inProg ? 'text-[var(--accent-text)] font-medium' : 'text-[var(--text-secondary)]'}`}>
                          {done ? t('statusDone') : inProg ? t('statusInProgress') : t('statusNext')}
                        </span>
                        <span className="w-16 text-right text-[13px] text-[var(--text-secondary)] shrink-0">
                          {f.hours_today}h
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="text-[12.5px] text-[var(--text-tertiary)] pt-1">
                  {t('todayFooterHint')}
                </p>
              </div>
            </div>
          )
        })()}

        {tab === 'items' && (
          <div className="space-y-4">
            {sched?.bottleneck && (
              <div className="p-3.5 md:p-4 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)] flex items-start sm:items-center gap-3">
                <Flag size={18} className="text-[var(--danger)] shrink-0 mt-0.5 sm:mt-0" />
                <div className="text-sm">
                  <div className="font-semibold text-[var(--danger)]">
                    {t('bottleneck')}: “{sched.bottleneck.title}”
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {sched.bottleneck.stuck_count}/{sched.bottleneck.total_team} teammates below 40% (avg {sched.bottleneck.avg_progress}%).
                  </div>
                </div>
              </div>
            )}

            {/* Mode filter pills */}
            <div className="flex items-center gap-2 flex-wrap">
              {(
                [
                  ['all', `${t('allFilter')} (${snap.items.length})`],
                  ['shared_progress', `${t('modeShared')} (${snap.items.filter((i) => i.item_mode !== 'assigned_task').length})`],
                  ['assigned_task', `${t('modeTask')} (${snap.items.filter((i) => i.item_mode === 'assigned_task').length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  onClick={() => setModeFilter(k)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                    modeFilter === k
                      ? 'bg-[var(--bg-hover)] border-[var(--border-strong)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-secondary)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {filteredItems.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-[var(--border-strong)] text-center space-y-3">
                <p className="text-sm text-[var(--text-secondary)]">
                  {t('noItemsYet')}
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <button onClick={() => setShowBlueprint(true)} className="h-9 px-4 rounded-lg ui-btn-primary text-white text-xs font-semibold inline-flex items-center gap-1.5">
                    <BookOpen size={14} /> {t('importBlueprintBtn')}
                  </button>
                  <button onClick={() => setShowAdd(true)} className="h-9 px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium">
                    + {t('addItem')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredItems.map((it) => {
                  const si = schedByItem[it.id]
                  const docsCount = trackDocs.filter((d) => d.item_id === it.id).length
                  const isTask = it.item_mode === 'assigned_task'
                  return (
                    <div
                      key={it.id}
                      onClick={() => setOpenSubjectId(it.id)}
                      className="ui-card-interactive p-4 cursor-pointer"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {it.my_percent === 100 || it.task_status === 'done' ? (
                            <CheckCircle2 size={18} className="text-[var(--success)] mt-0.5 shrink-0" />
                          ) : isTask ? (
                            <Briefcase size={17} className="text-[var(--purple)] mt-0.5 shrink-0" />
                          ) : (
                            <CircleDot size={17} className="text-[var(--accent)] mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold">{it.title}</span>
                              <Badge tone={isTask ? 'purple' : 'accent'}>
                                {isTask ? t('taskBadge') : t('sharedBadge')}
                              </Badge>
                              {si && it.my_percent < 100 && (
                                <Badge tone={si.is_critical ? 'danger' : 'neutral'}>
                                  {si.is_critical ? t('criticalPath') : `${t('mustStartBy')} ${si.must_start_by}`}
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5 flex-wrap text-xs text-[var(--text-tertiary)] mt-1">
                              <span>{it.group_name}</span>
                              <span>·</span>
                              <span>
                                {si?.book_start_unit && si?.book_end_unit && rawUnit !== 'hours'
                                  ? `${formatUnitSliceHuman(si.book_start_unit, si.book_end_unit, rawUnit, locale)} (~${formatDurationHuman(it.norm_hours, locale)})`
                                  : `${it.unit_size} ${unitLabel} (~${formatDurationHuman(it.norm_hours, locale)})`}
                              </span>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void openOrCreateChapterNote(it, false)
                                }}
                                className="inline-flex items-center gap-1 text-[var(--accent-text)] font-medium hover:underline"
                              >
                                <FileText size={12} />
                                {docsCount > 0 ? `${docsCount} ${t('notes').toLowerCase()} ↗` : t('newNoteShort')}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Right side: Jira Assign/Status OR Shared 0-100% progress */}
                        <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap shrink-0" onClick={(e) => e.stopPropagation()}>
                          {isTask ? (
                            <>
                              <select
                                value={it.task_status || 'todo'}
                                onChange={(e) => handleStatus(it.id, e.target.value)}
                                className="h-8 px-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] text-xs font-medium"
                              >
                                {TASK_STATUSES.map((s) => (
                                  <option key={s.value} value={s.value}>{s.label}</option>
                                ))}
                              </select>
                              {it.assignee_name ? (
                                <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg-subtle)] text-xs">
                                  <Avatar name={it.assignee_name} size={18} />
                                  <span className="max-w-[90px] truncate">{it.assignee_name}</span>
                                </div>
                              ) : (
                                <button
                                  onClick={() => handleClaim(it.id)}
                                  className="h-8 px-2.5 rounded-md bg-[var(--purple-soft)] text-[var(--purple)] text-xs font-semibold hover:opacity-85"
                                >
                                  {t('claimTask')}
                                </button>
                              )}
                            </>
                          ) : (
                            <div className="flex items-center gap-2 w-40">
                              <ProgressBar percent={it.my_percent} color={it.my_percent === 100 ? 'var(--success)' : 'var(--accent)'} />
                              <span className="text-xs font-semibold w-9 text-right">{it.my_percent}%</span>
                            </div>
                          )}

                          {canEdit && (
                            <>
                              <button
                                onClick={() => openItemPlanModal(it)}
                                title={t('editItemPlan')}
                                className="h-8 w-8 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] inline-flex items-center justify-center"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                onClick={() => openProgress(it)}
                                className="h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium hover:bg-[var(--bg-hover)]"
                              >
                                {t('update')}
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => setOpenSubjectId(it.id)}
                            className="h-8 px-2.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium hover:opacity-90"
                          >
                            {t('openSubject')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: TRACK DOCS (Figma Screen 26 — all documents gathered in this project) */}
        {tab === 'docs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                {(
                  [
                    ['all', `${t('allCategories')} (${trackDocs.length})`],
                    ['items', `${t('linkedToTasksFilter')} (${trackDocs.filter((d) => !!d.item_id).length})`],
                    ['track', `${t('projectWideFilter')} (${trackDocs.filter((d) => !d.item_id).length})`],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    onClick={() => setDocFilter(k)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium border ${
                      docFilter === k
                        ? 'bg-[var(--bg-hover)] border-[var(--border-strong)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/v1/vault/export?team_id=${teamId}&track_id=${trackId}`}
                  className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)]"
                >
                  <Download size={14} /> {t('exportProjectZip')}
                </a>
                <button
                  onClick={() => setShowNewDoc({})}
                  className="h-8 px-3 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> {t('newDocHere')}
                </button>
              </div>
            </div>

            <div className="ui-card divide-y divide-[var(--border-default)]">
              {filteredDocs.length === 0 ? (
                <div className="p-8 text-center text-sm text-[var(--text-tertiary)]">
                  {t('noTrackDocsYet')}
                </div>
              ) : (
                filteredDocs.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => openNoteById(d.id)}
                    className="w-full px-4 md:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] text-left"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <FileText size={16} className="text-[var(--accent)] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{d.title}</div>
                        <div className="flex items-center gap-2 text-xs text-[var(--text-tertiary)] mt-0.5 flex-wrap">
                          <Avatar name={d.author_name} size={16} />
                          <span>{d.author_name}</span>
                          {d.last_commit_msg && <span className="truncate max-w-[260px]">· #{d.latest_rev_num}: “{d.last_commit_msg}”</span>}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                      <Badge tone={d.item_title ? 'accent' : 'neutral'}>{d.item_title || t('projectWideFilter')}</Badge>
                      <span className="hidden sm:inline-flex items-center gap-1 text-xs font-mono">
                        <span className="text-[var(--success)]">+{d.last_added}</span>
                        <span className="text-[var(--danger)]">-{d.last_removed}</span>
                      </span>
                      <Badge tone="neutral">
                        <History size={11} className="mr-1" /> {d.revision_count || 1}
                      </Badge>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB: DAILY SCHEDULE — 7-DAY CALENDAR MATRIX (Desktop 6:10) & DAY STRIP (Mobile 9:97) */}
        {tab === 'schedule' && sched && (() => {
          const baseToday = sched.today ? new Date(`${sched.today}T00:00:00`) : new Date()
          baseToday.setHours(0, 0, 0, 0)
          const startDt = new Date(baseToday.getTime() + weekOffset * 7 * 86400000)

          const jsDayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
          const weekDays = Array.from({ length: 7 }, (_, i) => {
            const dt = new Date(startDt.getTime() + i * 86400000)
            const y = dt.getFullYear()
            const m = String(dt.getMonth() + 1).padStart(2, '0')
            const d = String(dt.getDate()).padStart(2, '0')
            const iso = `${y}-${m}-${d}`
            const wdKey = jsDayKeys[dt.getDay()]
            const override = calendar?.days_off?.find((o) => o.date === iso)
            const freeHrs =
              override !== undefined
                ? Math.max(0, Number(override.available_hours) || 0)
                : calendar
                  ? Number(calendar.weekly_hours[wdKey]) || 0
                  : 1.5
            return {
              iso,
              dayNum: dt.getDate(),
              wdKey,
              wdLabel: WEEK_DAY_LABELS[wdKey][locale],
              freeHrs,
            }
          })

          const weekIsoSet = new Set(weekDays.map((d) => d.iso))
          const activeMobIso =
            selectedMobileDayIso && weekIsoSet.has(selectedMobileDayIso)
              ? selectedMobileDayIso
              : weekDays[0].iso

          const matrixItems = sched.items.filter(
            (si) =>
              (si.day_slices && si.day_slices.some((sl) => weekIsoSet.has(sl.date))) ||
              (si.planned_start <= weekDays[6].iso && si.planned_end >= weekDays[0].iso),
          )
          const visibleRows = matrixItems.length > 0 ? matrixItems : sched.items.slice(0, 8)

          const uShort = unitShort(rawUnit, locale)
          const avgUph =
            sched.remaining_hours > 0 && sched.total_units
              ? Math.max(1, (sched.total_units - (sched.completed_units || 0)) / sched.remaining_hours)
              : 15
          const deficitUnits = Math.max(1, Math.round(sched.deficit_hours * avgUph))
          const extendQf = sched.quick_fixes.find((q) => q.kind === 'extend_deadline')
          const hoursQf = sched.quick_fixes.find((q) => q.kind === 'add_hours')
          const deferQf = sched.quick_fixes.find((q) => q.kind === 'defer_flexible')

          return (
            <div className="space-y-6">
              {/* Human Overload Resolution Card (matches Figma 6:86 & 9:97) */}
              {sched.is_overloaded && (
                <div className="rounded-[16px] bg-[var(--warning-soft)] border border-[var(--warning)] p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-[15px] font-bold text-[var(--warning)]">
                      {rawUnit === 'hours'
                        ? `${t('overloadHumanHeadlinePrefix')} ${formatDurationHuman(sched.deficit_hours, locale)}`
                        : `${t('overloadHumanHeadlinePrefix')} ${deficitUnits} ${uShort} (~${formatDurationHuman(sched.deficit_hours, locale)})`}
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[var(--bg-surface)] text-[var(--warning)] font-mono text-[11.5px] font-medium self-start sm:self-auto">
                      {t('overloadUnchangedForecast')} {formatDateShort(sched.projected_finish, locale)}
                    </span>
                  </div>
                  <p className="text-[13px] text-[var(--text-primary)]">{t('overloadHumanDesc')}</p>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {extendQf && (
                      <button
                        type="button"
                        onClick={() => applyQuickFix(extendQf)}
                        className="h-9 px-4 rounded-[10px] ui-btn-primary text-white text-[12.5px] font-semibold"
                      >
                        {t('qfMoveFinishRecommended')} {formatDateShort(extendQf.value, locale)} {t('qfRecommendedSuffix')}
                      </button>
                    )}
                    {hoursQf && (
                      <button
                        type="button"
                        onClick={() => applyQuickFix(hoursQf)}
                        className="h-9 px-3.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--text-primary)]"
                      >
                        {t('qfAddMinutesLabel')} (+{formatHoursChip(parseFloat(hoursQf.value) || 1, locale)} {t('perWeek')})
                      </button>
                    )}
                    {deferQf && (
                      <button
                        type="button"
                        onClick={() => applyQuickFix(deferQf)}
                        className="h-9 px-3.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--text-primary)]"
                      >
                        {t('qfMakeOptionalLabel')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Week Navigation Header (matches Figma 6:99) */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  {t('weekHeaderPrefix')} {formatDateShort(weekDays[0].iso, locale)} – {formatDateShort(weekDays[6].iso, locale)}
                </h2>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWeekOffset((w) => w - 1)}
                    className="h-8 w-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center text-[var(--text-secondary)]"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekOffset(0)}
                    className="h-8 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--accent-text)]"
                  >
                    {t('currentWeekBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekOffset((w) => w + 1)}
                    className="h-8 w-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center text-[var(--text-secondary)]"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>

              {snap.items.length === 0 ? (
                <div className="rounded-[16px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
                  <p className="text-sm text-[var(--text-secondary)]">{t('noItemsYet')}</p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setShowBlueprint(true)}
                      className="h-9 px-4 rounded-[10px] ui-btn-primary text-white text-xs font-semibold"
                    >
                      {t('importTocBtn3')}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* DESKTOP 7-DAY CALENDAR MATRIX (md+, matches Figma 6:10) */}
                  <div className="hidden md:block rounded-[16px] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden shadow-[var(--shadow-card)]">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-[var(--bg-sidebar)] border-b border-[var(--border-default)]">
                            <th className="text-left px-4 py-3 font-medium text-[var(--text-secondary)] w-[250px]">
                              {t('colChapterStep')}
                            </th>
                            {weekDays.map((wd) => (
                              <th key={wd.iso} className="px-2 py-3 text-center font-semibold text-[var(--text-primary)] min-w-[104px]">
                                {wd.wdLabel} {wd.dayNum}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]">
                          {visibleRows.map((si) => {
                            const fullIt = snap.items.find((x) => x.id === si.item_id)
                            return (
                              <tr key={si.item_id} className="hover:bg-[var(--bg-sidebar)]/40 transition-colors">
                                <td className="px-4 py-3.5">
                                  <button
                                    type="button"
                                    onClick={() => fullIt && void openOrCreateChapterNote(fullIt, false)}
                                    className="text-left group space-y-0.5 max-w-[235px]"
                                  >
                                    <div className="text-[13px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-text)] truncate">
                                      {si.title}
                                    </div>
                                    <div className="text-[11px] font-mono text-[var(--text-tertiary)]">
                                      {si.my_percent === 100
                                        ? `✓ ${t('done100')}`
                                        : si.book_start_unit && si.book_end_unit && rawUnit !== 'hours'
                                          ? `${formatUnitSliceHuman(si.book_start_unit, si.book_end_unit, rawUnit, locale)} · ${si.my_percent}%`
                                          : `${si.my_percent}% · ${formatDurationHuman(si.remaining_hours, locale)}`}
                                    </div>
                                  </button>
                                </td>
                                {weekDays.map((wd) => {
                                  const sl = si.day_slices?.find((s) => s.date === wd.iso)
                                  if (!sl) {
                                    return (
                                      <td key={wd.iso} className="px-2 py-3 text-center text-[var(--text-tertiary)]/55 font-mono">
                                        —
                                      </td>
                                    )
                                  }
                                  const pastDue = Boolean(snap.track.due_date && wd.iso > snap.track.due_date)
                                  return (
                                    <td key={wd.iso} className="px-1.5 py-2.5 text-center">
                                      <button
                                        type="button"
                                        onClick={() => fullIt && openProgress(fullIt)}
                                        className={`w-full px-2 py-1.5 rounded-[10px] flex flex-col items-center justify-center gap-0.5 transition-opacity hover:opacity-90 ${
                                          pastDue
                                            ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                                            : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                        }`}
                                      >
                                        <span className="font-mono text-[11px] font-semibold whitespace-nowrap">
                                          {rawUnit === 'hours'
                                            ? formatDurationHuman(sl.hours, locale)
                                            : formatUnitSliceHuman(sl.from_unit, sl.to_unit, rawUnit, locale)}
                                        </span>
                                        <span className="text-[10.5px] text-[var(--text-secondary)]">
                                          {formatDurationHuman(sl.hours, locale)}
                                        </span>
                                      </button>
                                    </td>
                                  )
                                })}
                              </tr>
                            )
                          })}

                          {/* Clickable Daily Free Hours Footer Row (matches Figma 6:10 bottom row) */}
                          <tr className="bg-[var(--bg-sidebar)] font-medium">
                            <td className="px-4 py-3 text-[12.5px] text-[var(--text-primary)]">
                              {t('freePerDayRowLabel')}
                            </td>
                            {weekDays.map((wd) => (
                              <td key={wd.iso} className="px-2 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => void adjustSingleWeekdayHours(wd.wdKey, wd.iso)}
                                  className={`px-2.5 py-1 rounded-lg font-mono text-[11.5px] transition-colors ${
                                    wd.freeHrs > 0
                                      ? 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-text)]'
                                      : 'text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)]'
                                  }`}
                                >
                                  {wd.freeHrs > 0 ? formatHoursChip(wd.freeHrs, locale) : t('dayOffWord')}
                                </button>
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* MOBILE 7-DAY HORIZONTAL DATE STRIP + VERTICAL AGENDA CARDS (< md, matches Figma 9:97) */}
                  <div className="md:hidden space-y-4">
                    <div className="grid grid-cols-7 gap-1.5">
                      {weekDays.map((wd) => {
                        const sel = wd.iso === activeMobIso
                        return (
                          <button
                            key={wd.iso}
                            type="button"
                            onClick={() => setSelectedMobileDayIso(wd.iso)}
                            className={`py-2.5 rounded-[12px] border flex flex-col items-center gap-0.5 transition-all ${
                              sel
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-white font-semibold'
                                : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-primary)]'
                            }`}
                          >
                            <span className={`text-[10.5px] ${sel ? 'text-white/85' : 'text-[var(--text-tertiary)]'}`}>
                              {wd.wdLabel}
                            </span>
                            <span className="text-[14px] font-bold">{wd.dayNum}</span>
                          </button>
                        )
                      })}
                    </div>

                    {(() => {
                      const chosenDay = weekDays.find((d) => d.iso === activeMobIso) || weekDays[0]
                      const slicesForDay = sched.items.flatMap((si) => {
                        const hit = si.day_slices?.find((s) => s.date === chosenDay.iso)
                        return hit ? [{ si, sl: hit }] : []
                      })
                      return (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                            <span className="font-semibold">
                              {formatDateShort(chosenDay.iso, locale)} ·{' '}
                              {chosenDay.freeHrs > 0 ? formatHoursChip(chosenDay.freeHrs, locale) : t('dayOffWord')}
                            </span>
                            <button
                              type="button"
                              onClick={() => void adjustSingleWeekdayHours(chosenDay.wdKey, chosenDay.iso)}
                              className="text-[var(--accent-text)] font-medium"
                            >
                              +{formatHoursChip(0.5, locale)} / {t('dayOffWord')}
                            </button>
                          </div>

                          {slicesForDay.length === 0 ? (
                            <div className="rounded-[14px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-center text-xs text-[var(--text-tertiary)]">
                              {chosenDay.freeHrs <= 0 ? t('dayOffWord') : t('allDoneTodayTitle')}
                            </div>
                          ) : (
                            slicesForDay.map(({ si, sl }) => {
                              const fullIt = snap.items.find((x) => x.id === si.item_id)
                              return (
                                <button
                                  key={`${si.item_id}-${sl.date}`}
                                  type="button"
                                  onClick={() => fullIt && openProgress(fullIt)}
                                  className="w-full p-4 rounded-[14px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-left space-y-2"
                                >
                                  <div className="text-[14px] font-semibold text-[var(--text-primary)]">{si.title}</div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-[11.5px] font-medium">
                                      {rawUnit === 'hours'
                                        ? formatDurationHuman(sl.hours, locale)
                                        : formatUnitSliceHuman(sl.from_unit, sl.to_unit, rawUnit, locale)}
                                    </span>
                                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                                      {formatDurationHuman(sl.hours, locale)}
                                    </span>
                                  </div>
                                </button>
                              )
                            })
                          )}
                        </div>
                      )
                    })()}
                  </div>
                </>
              )}
            </div>
          )
        })()}

        {/* TAB: MY FREE TIME — INTERACTIVE 7-DAY RHYTHM SCULPTOR */}
        {tab === 'freetime' && (
          <div className="space-y-5">
            <div className="rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-5 sm:p-6 space-y-5 shadow-[var(--shadow-card)]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-[18px] font-bold text-[var(--text-primary)]">{t('freeTimeCardTitle')}</h2>
                  <p className="text-[13px] text-[var(--text-secondary)]">{t('freeTimeCardDesc')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-xs font-semibold">
                    {t('totalPerWeekBadge')} {formatHoursChip(sched?.weekly_hours ?? 10, locale)} {t('perWeek')}
                  </span>
                  <button
                    type="button"
                    onClick={openMyPlanModal}
                    className="h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <SlidersHorizontal size={12} /> {t('bufferDaysOffTitle')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-2 sm:gap-3">
                {WEEK_DAY_KEYS.map((key) => {
                  const hrs = calendar ? Number(calendar.weekly_hours[key]) || 0 : 2
                  const barPct = hrs <= 0 ? 12 : Math.max(22, Math.round((hrs / 5) * 100))
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => void adjustSingleWeekdayHours(key)}
                      className="rounded-[14px] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-subtle)] border border-transparent hover:border-[var(--border-strong)] p-3 flex flex-col items-center justify-end gap-2 min-h-[150px] transition-all"
                    >
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          className={`w-8 sm:w-11 rounded-[8px] transition-all duration-200 ${
                            hrs > 0 ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                          }`}
                          style={{ height: `${Math.min(100, barPct)}%`, minHeight: hrs > 0 ? '26px' : '8px' }}
                        />
                      </div>
                      <span
                        className={`font-mono text-xs font-medium ${
                          hrs > 0 ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
                        }`}
                      >
                        {hrs > 0 ? formatHoursChip(hrs, locale) : t('dayOffWord')}
                      </span>
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {WEEK_DAY_LABELS[key][locale]}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: PACE BOARD (with Flexible Plan Adjustment Controls!) */}
        {tab === 'pace' && sched && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-secondary)] flex items-center gap-2">
                <Calendar size={14} className="text-[var(--accent)] shrink-0" />
                <span>{t('paceExplainer')}</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={openMyPlanModal}
                  className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <SlidersHorizontal size={13} /> {t('adjustMyPlan')}
                </button>
                {canEdit && (
                  <button
                    onClick={openEditTrackModal}
                    className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <CalendarClock size={13} /> {t('editPlan')}
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {(
                [
                  ['behind_3plus', t('behind3'), 'danger'],
                  ['behind_1_2', t('behind1'), 'warning'],
                  ['on_track', t('onTrack'), 'accent'],
                  ['ahead_1_2', t('ahead1'), 'success'],
                  ['ahead_3plus', t('ahead3'), 'success'],
                ] as const
              ).map(([bucket, label, tone]) => {
                const cards = sched.pace_board.filter((p) => p.bucket === bucket)
                return (
                  <div key={bucket} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-sidebar)] p-2.5 min-h-[260px] space-y-2.5">
                    <div
                      className="px-2.5 py-1.5 rounded-md text-xs font-semibold flex justify-between"
                      style={{ background: `var(--${tone}-soft)`, color: `var(--${tone})` }}
                    >
                      <span>{label}</span>
                      <span>{cards.length}</span>
                    </div>
                    {cards.map((c) => {
                      const isMe = c.user_id === currentUserId
                      const nextItem = snap.items.find((x) => x.my_percent < 100) || snap.items[0]
                      return (
                        <div key={c.user_id} className="p-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar name={c.user_name} size={24} />
                              <span className="text-xs font-semibold truncate">{c.user_name}</span>
                            </div>
                            <Badge tone="neutral">{roleLabel(c.role)}</Badge>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge tone={tone}>{c.days_delta > 0 ? `+${c.days_delta}d` : `${c.days_delta}d`}</Badge>
                            {c.at_risk && <Badge tone="danger">{t('atRiskBadge')}</Badge>}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">{c.current_item}</div>
                          <ProgressBar percent={c.overall_percent} color={`var(--${tone})`} />
                          {isMe && canEdit && (
                            <div className="pt-1 flex items-center gap-1.5">
                              {nextItem && (
                                <button
                                  onClick={() => openProgress(nextItem)}
                                  className="flex-1 h-7 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-[11px] font-medium"
                                >
                                  {t('update')}
                                </button>
                              )}
                              <button
                                onClick={openMyPlanModal}
                                className="flex-1 h-7 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] hover:opacity-90 text-[11px] font-medium"
                              >
                                {t('myPlanBtn')}
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* TAB 5: PARTICIPANTS & 3-ROLE MANAGEMENT (Admin / Editor / Guest) */}
        {tab === 'participants' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-4 flex-wrap text-[var(--text-secondary)]">
                <span><b className="text-[var(--purple)]">{t('roleAdmin')}</b> — {t('roleAdminDesc')}</span>
                <span><b className="text-[var(--accent-text)]">{t('roleEditor')}</b> — {t('roleEditorDesc')}</span>
                <span><b className="text-[var(--warning)]">{t('roleGuest')}</b> — {t('roleGuestDesc')}</span>
              </div>
              {canEdit && (
                <button
                  onClick={() => setShowInvite(true)}
                  className="h-8 px-3 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <UserPlus size={13} /> {t('invite')}
                </button>
              )}
            </div>

            <div className="ui-card overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-sidebar)] border-b border-[var(--border-default)]">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-[var(--text-tertiary)] uppercase">{t('participants')}</th>
                    <th className="text-left px-3 py-3 font-medium text-[var(--text-tertiary)] uppercase">{t('roleLabel')}</th>
                    {snap.items.map((it) => (
                      <th key={it.id} className="px-3 py-3 font-medium text-[var(--text-tertiary)] text-center max-w-[120px] truncate">
                        {it.title}
                      </th>
                    ))}
                    <th className="px-4 py-3 font-medium text-[var(--text-tertiary)] text-center uppercase">{t('overallCol')}</th>
                    {isAdmin && <th className="px-3 py-3 font-medium text-[var(--text-tertiary)] text-right uppercase">{t('actionsCol')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {snap.participants.map((p) => {
                    const isRowOwner = p.role === 'owner' || p.user_id === snap.track.owner_id
                    const isSelf = p.user_id === currentUserId
                    return (
                      <tr key={p.user_id} className="border-t border-[var(--border-default)]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={p.user_name} src={p.avatar_url} size={28} />
                            <div>
                              <div className="font-medium text-sm">
                                {p.user_name} {isSelf && <span className="text-xs text-[var(--text-tertiary)]">{t('youBadge')}</span>}
                              </div>
                              <div className="text-[11px] text-[var(--text-tertiary)]">@{p.username || p.user_email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {isAdmin && !isRowOwner && !isSelf ? (
                            <select
                              value={p.role}
                              onChange={(e) => handleChangeParticipantRole(p.user_id, e.target.value)}
                              className="h-7 px-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-medium"
                            >
                              <option value="admin">{t('roleAdmin')}</option>
                              <option value="editor">{t('roleEditor')}</option>
                              <option value="guest">{t('roleGuest')}</option>
                            </select>
                          ) : (
                            <Badge tone={isRowOwner ? 'purple' : p.role === 'admin' ? 'accent' : p.role === 'guest' ? 'warning' : 'neutral'}>
                              {roleLabel(isRowOwner ? 'owner' : p.role)}
                            </Badge>
                          )}
                        </td>
                        {snap.items.map((it) => {
                          const v = it.team_percents[p.user_id] ?? 0
                          const tone = v === 100 ? 'success' : v >= 50 ? 'accent' : v > 0 ? 'warning' : 'neutral'
                          return (
                            <td key={it.id} className="px-2 py-2 text-center">
                              <span
                                className="inline-block w-14 py-1.5 rounded-md font-semibold"
                                style={{
                                  background: tone === 'neutral' ? 'var(--bg-subtle)' : `var(--${tone}-soft)`,
                                  color: tone === 'neutral' ? 'var(--text-tertiary)' : `var(--${tone})`,
                                }}
                              >
                                {v}%
                              </span>
                            </td>
                          )
                        })}
                        <td className="px-4 py-3 text-center font-semibold text-sm">{p.overall}%</td>
                        {isAdmin && (
                          <td className="px-3 py-3 text-right">
                            {!isRowOwner && !isSelf && (
                              <button
                                onClick={() => handleRemoveParticipant(p.user_id, p.user_name)}
                                className="text-xs font-medium text-[var(--danger)] hover:underline"
                              >
                                {t('removeAction')}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 6: COMPLETE TRACK EVENT HISTORY (All Track Events for Creator/Admins + Filters) */}
        {tab === 'history' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-secondary)] flex items-center gap-2">
                <Activity size={14} className="text-[var(--accent)] shrink-0" />
                <span>
                  {isAdmin ? t('adminFullLogDesc') : t('historyNotice')}
                </span>
              </div>
              {isAdmin && <Badge tone="purple">{trackEvents.length}</Badge>}
            </div>

            {/* Category + Participant Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    ['all', `${t('allEvents')} (${trackEvents.length})`],
                    ['progress', t('catProgress')],
                    ['plan', t('catPlan')],
                    ['item', t('catItems')],
                    ['member', t('catMembers')],
                    ['doc', t('catDocs')],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    onClick={() => setEventCatFilter(k)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                      eventCatFilter === k
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <select
                value={eventActorFilter}
                onChange={(e) => setEventActorFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs"
              >
                <option value="all">{t('allParticipants')}</option>
                {snap.participants.map((p) => (
                  <option key={p.user_id} value={p.user_id}>
                    {p.user_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="ui-card divide-y divide-[var(--border-default)]">
              {filteredEvents.length === 0 ? (
                <div className="p-8 text-center text-sm text-[var(--text-tertiary)]">{t('noChangesYet')}</div>
              ) : (
                filteredEvents.map((ev) => {
                  const toneMap: Record<string, 'accent' | 'success' | 'warning' | 'purple' | 'danger' | 'neutral'> = {
                    plan: 'warning',
                    progress: 'success',
                    member: 'purple',
                    doc: 'accent',
                    item: 'accent',
                    track: 'neutral',
                  }
                  const actionLabels: Record<string, string> = {
                    track_created: t('actTrackCreated'),
                    track_updated: t('actTrackUpdated'),
                    deadline_changed: t('actDeadlineChanged'),
                    plan_updated: t('actPlanUpdated'),
                    item_created: t('actItemCreated'),
                    item_updated: t('actItemUpdated'),
                    item_deleted: t('actItemDeleted'),
                    task_claimed: t('actTaskClaimed'),
                    progress_updated: t('actProgressUpdated'),
                    invite_sent: t('actInviteSent'),
                    invite_accepted: t('actInviteAccepted'),
                    invite_declined: t('actInviteDeclined'),
                    role_changed: t('actRoleChanged'),
                    member_removed: t('actMemberRemoved'),
                    doc_created: t('actDocCreated'),
                    doc_updated: t('actDocUpdated'),
                  }
                  const catBadge = toneMap[ev.category] || 'neutral'
                  return (
                    <div key={ev.id} className="p-4 flex items-start gap-3">
                      <Avatar name={ev.actor_name || 'User'} src={ev.actor_avatar_url} size={32} />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap text-sm">
                          <span className="font-semibold">{ev.actor_name}</span>
                          <span className="text-[var(--text-secondary)]">{actionLabels[ev.action] || ev.action}</span>
                          {ev.target_title && <span className="font-medium">“{ev.target_title}”</span>}
                          <Badge tone={catBadge}>{ev.category}</Badge>
                        </div>
                        {ev.details && <p className="text-xs text-[var(--text-secondary)]">{ev.details}</p>}
                        {ev.category === 'doc' && ev.target_id && (
                          <button
                            onClick={() => openNoteById(ev.target_id!)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-default)] hover:border-[var(--accent)] text-xs font-medium text-[var(--accent-text)]"
                          >
                            <FileText size={12} /> {t('openDocBtn')}
                          </button>
                        )}
                        <div className="text-[11px] text-[var(--text-tertiary)]">
                          {new Date(ev.created_at).toLocaleString()}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Modal: Tactile Obsidian Update Progress 0-100% */}
      {editItem && (
        <Modal
          size="lg"
          noBodyPadding
          title={`${t('updateProgress')} · ${editItem.title}`}
          badge={
            pct !== editItem.my_percent ? (
              <Badge tone={pct > editItem.my_percent ? 'success' : 'warning'}>
                {pct > editItem.my_percent ? `+${pct - editItem.my_percent}%` : `${pct - editItem.my_percent}%`} delta
              </Badge>
            ) : undefined
          }
          onClose={() => setEditItem(null)}
        >
          <form onSubmit={saveProgress} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              {/* Big Tabular JetBrains Mono Delta + Quick Step Pills */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-sm font-mono text-[var(--text-tertiary)]">{editItem.my_percent}%</span>
                  <span className="text-[var(--text-tertiary)]">→</span>
                  <span className="text-3xl font-bold font-mono tracking-tight text-[var(--accent-text)]">{pct}%</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[0, 25, 50, 75, 100].map((v) => (
                    <button
                      type="button"
                      key={v}
                      onClick={() => setPct(v)}
                      className={`h-7 px-2.5 rounded-lg text-xs font-mono font-medium border transition-colors ${
                        pct === v
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                          : 'bg-[var(--bg-subtle)]/70 border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={100}
                value={pct}
                onChange={(e) => setPct(Number(e.target.value))}
                className="w-full h-2 cursor-pointer"
              />

              {bundle.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-default)] space-y-2.5">
                  <div className="ui-section-label">{t('what100Means')}</div>
                  {bundle.map((b, i) => (
                    <label key={i} className="flex items-center justify-between text-xs cursor-pointer gap-3">
                      <span className={`flex items-center gap-2 ${b.done ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
                        <input type="checkbox" checked={b.done} onChange={() => toggleBundleStep(i)} />
                        {b.label}
                      </span>
                      <span className={`font-mono text-[11px] ${b.done ? 'text-[var(--success)]' : 'text-[var(--text-tertiary)]'}`}>
                        {b.weight}%
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {/* Attach Project Document + Hours */}
              <div className="grid sm:grid-cols-[1fr_130px] gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block">{t('attachDoc')}</label>
                    <button
                      type="button"
                      onClick={() => {
                        const target = editItem
                        setEditItem(null)
                        setShowNewDoc({ itemId: target.id, itemTitle: target.title })
                      }}
                      className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                    >
                      + {t('newDocHere')}
                    </button>
                  </div>
                  <select
                    value={attachedNoteId}
                    onChange={(e) => setAttachedNoteId(e.target.value)}
                    className="w-full h-9 px-3 text-xs"
                  >
                    <option value="">{t('noneOption')}</option>
                    {trackDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} (#{d.latest_rev_num || 1} · +{d.last_added}/-{d.last_removed})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1">{t('actualHours')}</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={actualHrs}
                    onChange={(e) => setActualHrs(e.target.value)}
                    placeholder="1.5"
                    className="w-full h-9 px-3 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block mb-1">{t('whatLearned')}</label>
                <textarea
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t('commitMessagePlaceholder')}
                  className="w-full p-2.5 text-sm"
                />
              </div>
            </div>

            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                {t('cancel')}
              </button>
              <button className="h-8 px-3.5 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5">
                <span>
                  {t('saveChange')} ({pct}%)
                </span>
                <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Borderless Obsidian Add Subject or Jira Task */}
      {showAdd && (
        <Modal
          size="lg"
          noBodyPadding
          eyebrow={
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-default)] gap-0.5">
              <button
                type="button"
                onClick={() => setNewMode('shared_progress')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  newMode === 'shared_progress'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/60'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Users size={12} /> {t('modeShared')}
              </button>
              <button
                type="button"
                onClick={() => setNewMode('assigned_task')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  newMode === 'assigned_task'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/60'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Briefcase size={12} /> {t('modeTask')}
              </button>
            </div>
          }
          onClose={() => setShowAdd(false)}
        >
          <form onSubmit={addItem} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              <input
                required
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={t('title')}
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={t('description')}
                className="w-full p-2.5 text-sm"
              />

              {newMode === 'assigned_task' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block mb-1">{t('assignee')}</label>
                    <select value={newAssigneeId} onChange={(e) => setNewAssigneeId(e.target.value)} className="w-full h-9 px-2.5 text-xs">
                      <option value="">{t('unassigned')}</option>
                      {snap.participants.map((p) => (
                        <option key={p.user_id} value={p.user_id}>{p.user_name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1">{t('priorityLabel')}</label>
                    <select value={newPriority} onChange={(e) => setNewPriority(Number(e.target.value))} className="w-full h-9 px-2.5 text-xs">
                      <option value={1}>{t('prioHigh')}</option>
                      <option value={2}>{t('prioNormal')}</option>
                      <option value={3}>{t('prioLow')}</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block mb-1">{t('groupLabel')}</label>
                  <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} className="w-full h-9 px-3 text-xs" />
                </div>
                <div>
                  <label className="block mb-1">{t('sizeLabel')} ({unitLabel})</label>
                  <input type="number" step="0.5" value={newUnits} onChange={(e) => setNewUnits(e.target.value)} className="w-full h-9 px-3 text-xs font-mono" />
                </div>
                <div>
                  <label className="block mb-1">{t('estHoursLabel')}</label>
                  <input type="number" step="0.5" value={newHours} onChange={(e) => setNewHours(e.target.value)} className="w-full h-9 px-3 text-xs font-mono" />
                </div>
              </div>

              {snap.items.length > 0 && (
                <div>
                  <label className="block mb-1">{t('dependsOnLabel')}</label>
                  <select value={newDep} onChange={(e) => setNewDep(e.target.value)} className="w-full h-9 px-3 text-xs">
                    <option value="">{t('noneOption')}</option>
                    {snap.items.map((x) => (
                      <option key={x.id} value={x.id}>{x.title}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                {t('cancel')}
              </button>
              <button className="h-8 px-3.5 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5">
                <span>{t('create')}</span>
                <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: New Project Doc */}
      {showNewDoc && (
        <Modal
          noBodyPadding
          eyebrow={
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <FileText size={13} className="text-[var(--accent-text)]" />
              <span>{t('newDocHere')}</span>
              <span className="text-[var(--text-tertiary)]">·</span>
              <span className="text-[var(--text-primary)] truncate max-w-[200px]">{showNewDoc.itemTitle || snap.track.title}</span>
            </span>
          }
          onClose={() => setShowNewDoc(null)}
        >
          <form onSubmit={createProjectDoc} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              <input
                required
                autoFocus
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder={t('untitled')}
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />
              <div className="space-y-1.5">
                <div className="ui-section-label">{t('accessLabel')}</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['track', t('visTrack'), t('projectLabel')],
                      ['team', t('visTeam'), t('teamLabel')],
                      ['private', t('visPrivate'), t('myDrafts')],
                    ] as const
                  ).map(([val, lbl, sub]) => {
                    const active = docVis === val
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setDocVis(val)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                            : 'bg-[var(--bg-subtle)]/60 border-[var(--border-default)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className={`text-xs font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>{lbl}</div>
                        <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">{sub}</div>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewDoc(null)}
                className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                {t('cancel')}
              </button>
              <button className="h-8 px-3.5 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5">
                <span>{t('create')}</span>
                <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Invite to Track (Tactile 3-Role Cards) */}
      {showInvite && (
        <Modal
          size="lg"
          noBodyPadding
          title={`${t('invite')} · ${snap.track.title}`}
          onClose={() => setShowInvite(false)}
        >
          <form onSubmit={sendInvite} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              <div>
                <label className="block mb-1.5">{t('username')}</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-[var(--accent-text)] select-none">@</span>
                  <input
                    required
                    autoFocus
                    type="text"
                    value={invEmail}
                    onChange={(e) => setInvEmail(e.target.value.replace(/^@+/, ''))}
                    placeholder={t('usernameOrEmailPlaceholder')}
                    className="w-full h-10 pl-8 pr-3 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="ui-section-label">{t('roleLabel')}</div>
                <div className={`grid ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2`}>
                  {(
                    [
                      ['editor', t('roleEditor'), t('roleEditorDesc'), true],
                      ['admin', t('roleAdmin'), t('roleAdminDesc'), isAdmin],
                      ['guest', t('roleGuest'), t('roleGuestDesc'), true],
                    ] as const
                  )
                    .filter(([, , , show]) => show)
                    .map(([roleKey, roleTitle, roleDesc]) => {
                      const active = invRole === roleKey
                      return (
                        <button
                          key={roleKey}
                          type="button"
                          onClick={() => setInvRole(roleKey)}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                              : 'bg-[var(--bg-subtle)]/60 border-[var(--border-default)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div className={`text-xs font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
                            {roleTitle}
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)] mt-1 leading-snug">{roleDesc}</div>
                        </button>
                      )
                    })}
                </div>
              </div>

              <div>
                <label className="block mb-1">{t('inviteMessageLabel')}</label>
                <textarea
                  rows={2}
                  value={invMsg}
                  onChange={(e) => setInvMsg(e.target.value)}
                  placeholder={t('inviteMessagePlaceholder')}
                  className="w-full p-2.5 text-sm"
                />
              </div>
            </div>

            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                {t('cancel')}
              </button>
              <button className="h-8 px-3.5 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5">
                <span>{t('invite')}</span>
                <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Edit Track Plan & Deadline */}
      {showEditTrack && (
        <Modal title={t('editPlan')} subtitle={snap.track.title} onClose={() => setShowEditTrack(false)}>
          <form onSubmit={saveTrackPlan} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('title')}</label>
              <input
                required
                value={trTitleEdit}
                onChange={(e) => setTrTitleEdit(e.target.value)}
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('description')}</label>
              <textarea
                rows={2}
                value={trDescEdit}
                onChange={(e) => setTrDescEdit(e.target.value)}
                className="w-full p-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('dueDate')}</label>
              <input
                type="date"
                value={trDueEdit}
                onChange={(e) => setTrDueEdit(e.target.value)}
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
              <div className="flex items-center gap-1.5 flex-wrap mt-2">
                {[3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setTrDueEdit(addDaysISO(trDueEdit || sched?.today || '', d))}
                    className="h-7 px-2.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] text-xs font-medium"
                  >
                    +{d}d
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setTrDueEdit('')}
                  className="h-7 px-2.5 rounded-md border border-[var(--border-default)] text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                >
                  {t('autoLabel')}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('trackType')}</label>
                <select
                  value={trKindEdit}
                  onChange={(e) => setTrKindEdit(e.target.value as 'together' | 'individual' | 'tasks')}
                  className="w-full h-9 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                >
                  <option value="together">{t('together')}</option>
                  <option value="individual">{t('individual')}</option>
                  <option value="tasks">{t('tasks')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('planningUnit')}</label>
                <select
                  value={trUnitEdit}
                  onChange={(e) => setTrUnitEdit(e.target.value as 'hours' | 'pages' | 'lectures' | 'problems')}
                  className="w-full h-9 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                >
                  <option value="hours">{t('unitHours')}</option>
                  <option value="pages">{t('unitPages')}</option>
                  <option value="lectures">{t('unitLectures')}</option>
                  <option value="problems">{t('unitProblems')}</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowEditTrack(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-lg ui-btn-primary text-white text-sm font-medium">{t('save')}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Edit Item Schedule (Hours / Priority / Pinned Start / Custom Due / Delete) */}
      {editPlanItem && (
        <Modal title={t('editItemPlan')} subtitle={editPlanItem.title} onClose={() => setEditPlanItem(null)}>
          <form onSubmit={saveItemPlan} className="space-y-3.5">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('title')}</label>
                <input
                  required
                  value={ipTitle}
                  onChange={(e) => setIpTitle(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('groupLabel')}</label>
                <input
                  value={ipGroup}
                  onChange={(e) => setIpGroup(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('sizeLabel')} ({unitLabel})</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={ipUnits}
                  onChange={(e) => setIpUnits(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('estHoursLabel')}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={ipHours}
                  onChange={(e) => setIpHours(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('priorityLabel')}</label>
                <select
                  value={ipPriority}
                  onChange={(e) => setIpPriority(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                >
                  <option value={1}>{t('prioHigh')}</option>
                  <option value={2}>{t('prioNormal')}</option>
                  <option value={3}>{t('prioLow')}</option>
                </select>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('pinnedStartLabel')}</label>
                <input
                  type="date"
                  value={ipStart}
                  onChange={(e) => setIpStart(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
                <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                  {[0, 1, 3, 7].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setIpStart(addDaysISO(sched?.today || '', d))}
                      className="h-6 px-2 rounded border border-[var(--border-default)] bg-[var(--bg-sidebar)] text-[11px] hover:border-[var(--accent)]"
                    >
                      {d === 0 ? t('today') : `+${d}d`}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setIpStart('')}
                    className="h-6 px-2 rounded border border-[var(--border-default)] text-[11px] text-[var(--text-tertiary)]"
                  >
                    {t('autoLabel')}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('itemDueLabel')}</label>
                <input
                  type="date"
                  value={ipDue}
                  onChange={(e) => setIpDue(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
            </div>
            {snap.items.length > 1 && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('dependsOnLabel')}</label>
                <select
                  value={ipDep}
                  onChange={(e) => setIpDep(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                >
                  <option value="">{t('noneOption')}</option>
                  {snap.items
                    .filter((x) => x.id !== editPlanItem.id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => handleDeleteItem(editPlanItem.id)}
                className="h-9 px-3 rounded-md bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Trash2 size={13} /> {t('deleteBtn')}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditPlanItem(null)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                  {t('cancel')}
                </button>
                <button className="h-9 px-4 rounded-lg ui-btn-primary text-white text-sm font-medium">{t('save')}</button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Flexibly Adjust My Plan (Weekly Hours, Days Off, WIP, Buffer, Target Date) */}
      {showMyPlan && calDraft && (
        <Modal
          title={t('adjustMyPlan')}
          subtitle={t('adjustPlanSubtitle')}
          onClose={() => setShowMyPlan(false)}
        >
          <form onSubmit={saveMyPlan} className="space-y-4">
            {/* Weekly hours per weekday */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
                {t('weeklyHours')} ({t('totalLabel')}:{' '}
                {WEEK_DAY_KEYS.reduce((acc, k) => acc + (Number(calDraft.weekly_hours[k]) || 0), 0).toFixed(1)}h {t('perWeek')})
              </label>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEK_DAY_KEYS.map((k) => (
                  <div key={k} className="text-center">
                    <div className="text-[11px] font-medium text-[var(--text-tertiary)] mb-1">{WEEK_DAY_LABELS[k]?.[locale] ?? k}</div>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="16"
                      value={calDraft.weekly_hours[k] ?? 0}
                      onChange={(e) =>
                        setCalDraft({
                          ...calDraft,
                          weekly_hours: { ...calDraft.weekly_hours, [k]: parseFloat(e.target.value) || 0 },
                        })
                      }
                      className="w-full h-9 px-1 text-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('wipLimit')}</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={calDraft.wip_limit}
                  onChange={(e) => setCalDraft({ ...calDraft, wip_limit: Number(e.target.value) || 2 })}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('safetyBuffer')}</label>
                <input
                  type="number"
                  min={0}
                  max={45}
                  value={calDraft.safety_buffer_pct}
                  onChange={(e) => setCalDraft({ ...calDraft, safety_buffer_pct: Number(e.target.value) || 0 })}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
            </div>

            {canEdit && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {t('dueDate')} ({snap.track.title})
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="date"
                    value={trDueEdit}
                    onChange={(e) => setTrDueEdit(e.target.value)}
                    className="flex-1 min-w-[150px] h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                  />
                  {[3, 7, 14].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setTrDueEdit(addDaysISO(trDueEdit || sched?.today || '', d))}
                      className="h-9 px-2.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] text-xs font-medium"
                    >
                      +{d}d
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Days off / special busy days */}
            <div className="p-3 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-default)] space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">{t('bufferDaysOffTitle')}</div>
              <div className="grid grid-cols-[1fr_70px_1fr_auto] gap-1.5">
                <input
                  type="date"
                  value={dayOffDate}
                  onChange={(e) => setDayOffDate(e.target.value)}
                  className="h-8 px-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="12"
                  value={dayOffHours}
                  onChange={(e) => setDayOffHours(e.target.value)}
                  placeholder="0h"
                  className="h-8 px-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                />
                <input
                  value={dayOffReason}
                  onChange={(e) => setDayOffReason(e.target.value)}
                  placeholder={t('dayOffReasonPlaceholder')}
                  className="h-8 px-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!dayOffDate) return
                    const filtered = (calDraft.days_off || []).filter((x) => x.date !== dayOffDate)
                    setCalDraft({
                      ...calDraft,
                      days_off: [...filtered, { date: dayOffDate, available_hours: parseFloat(dayOffHours) || 0, reason: dayOffReason }],
                    })
                    setDayOffDate('')
                    setDayOffReason('')
                  }}
                  className="h-8 px-2.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold"
                >
                  +
                </button>
              </div>
              {(calDraft.days_off || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {calDraft.days_off.map((d) => (
                    <span
                      key={d.date}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px]"
                    >
                      <b>{d.date}</b> ({d.available_hours}h){d.reason ? ` · ${d.reason}` : ''}
                      <button
                        type="button"
                        onClick={() =>
                          setCalDraft({ ...calDraft, days_off: calDraft.days_off.filter((x) => x.date !== d.date) })
                        }
                        className="text-[var(--danger)] font-bold"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowMyPlan(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button
                disabled={planSaving}
                className="h-9 px-4 rounded-lg ui-btn-primary text-white text-sm font-medium disabled:opacity-50"
              >
                {planSaving ? '…' : t('applyRecalculate')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* APS Quick-Fix Confirmation Preview Modal (never writes before explicit confirmation) */}
      {pendingQuickFix && (
        <Modal title={t('confirmPlanChangeTitle')} onClose={() => setPendingQuickFix(null)} size="md">
          <div className="space-y-3 text-[13px]">
            <div className="font-medium text-[var(--text-primary)]">{pendingQuickFix.label}</div>
            <p className="text-[var(--text-secondary)] leading-relaxed">{pendingQuickFix.summary}</p>
            <div className="px-3 py-2 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-default)] text-xs text-[var(--text-secondary)]">
              {t('scopeLabel')}: <span className="text-[var(--text-primary)] font-medium">{pendingQuickFix.scope}</span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingQuickFix(null)}
                className="h-9 px-3.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={applyingQuickFix}
                onClick={() => void confirmQuickFix()}
                className="h-9 px-4 rounded-lg ui-btn-primary text-white text-xs font-semibold disabled:opacity-50"
              >
                {applyingQuickFix ? t('applying') : t('applyBtn')}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {showBlueprint && (
        <BlueprintImporterModal
          trackId={trackId}
          planningUnit={snap.track.planning_unit}
          onClose={() => setShowBlueprint(false)}
          onImported={() => {
            void load()
            onWorkspaceChanged?.()
          }}
        />
      )}
    </div>
  )
}
