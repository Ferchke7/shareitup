import React, { useEffect, useRef, useState } from 'react'
import {
  Layers,
  Mail,
  BookOpen,
  Calendar,
  Share2,
  Settings,
  Gauge,
  Plus,
  Moon,
  Sun,
  Check,
  X,
  PanelLeft,
  Search,
  FileText,
  Sparkles,
  Folder,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import {
  api,
  AppNotification,
  CalendarSettings,
  Note,
  ProgressChange,
  ScheduleResult,
  Team,
  Track,
  TrackInvite,
  TrackSnapshot,
  User,
} from './lib/api'
import { Locale, useI18n } from './i18n'
import {
  fmtUnitNum,
  formatDateShort,
  formatDurationHuman,
  unitShort,
} from './lib/apsHuman'
import { Avatar, Kbd, LangSwitcher, Modal } from './components/UI'
import { BlueprintImporterModal } from './components/BlueprintImporterModal'
import { LiveToastStack, NotificationBell, playNotificationChime } from './components/NotificationCenter'
import { AuthPage } from './pages/AuthPage'
import { TodayCockpitPage } from './pages/TodayCockpitPage'
import { GoalsAndRhythmPage } from './pages/GoalsAndRhythmPage'
import { TrackDetailPage } from './pages/TrackDetailPage'
import { LibraryAndEditorPage } from './pages/LibraryAndEditorPage'
import { PlanningProfilePage } from './pages/PlanningProfilePage'
import { SettingsPage } from './pages/SettingsPage'
import { GraphPage } from './pages/GraphPage'

type Page = 'home' | 'tracks' | 'track' | 'invites' | 'library' | 'graph' | 'profile' | 'settings'

export default function App() {
  const { t, locale, setLocale } = useI18n()
  const [user, setUser] = useState<User | null>(null)
  const [booted, setBooted] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('shareitup_theme') === 'dark')

  const [teams, setTeams] = useState<Team[]>([])
  const [teamId, setTeamId] = useState('')
  const [tracks, setTracks] = useState<Track[]>([])
  const [vaultNotes, setVaultNotes] = useState<Note[]>([])
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [activity, setActivity] = useState<ProgressChange[]>([])
  const [invites, setInvites] = useState<TrackInvite[]>([])
  const [calendar, setCalendar] = useState<CalendarSettings | null>(null)

  // Active book/goal metadata for Unified Sidebar
  const [activeSnap, setActiveSnap] = useState<TrackSnapshot | null>(null)
  const [activeSched, setActiveSched] = useState<ScheduleResult | null>(null)

  const [page, setPage] = useState<Page>('home')
  const [todayFilterTrackId, setTodayFilterTrackId] = useState('')
  const [activeTrackId, setActiveTrackId] = useState('')
  const [activeItemId, setActiveItemId] = useState<string | undefined>(undefined)
  const [activeTrackNoteId, setActiveTrackNoteId] = useState<string | undefined>(undefined)
  const [activeFocusItemId, setActiveFocusItemId] = useState<string | undefined>(undefined)
  const [activeSubTab, setActiveSubTab] = useState<'schedule' | 'items' | 'freetime' | undefined>(undefined)
  const [trackNavNonce, setTrackNavNonce] = useState(0)
  const [trackRefreshTick, setTrackRefreshTick] = useState(0)
  const [openNoteId, setOpenNoteId] = useState<string | undefined>(undefined)

  const [showNewTrack, setShowNewTrack] = useState(false)
  const [showNewTeam, setShowNewTeam] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)

  // ⌘K Search state
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQ, setSearchQ] = useState('')
  const [searchScope, setSearchScope] = useState<'all' | 'notes' | 'tracks'>('all')
  const [searchNotes, setSearchNotes] = useState<Note[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const searchSeqRef = useRef(0)

  // Project-scoped folders
  const [projectFolders, setProjectFolders] = useState<import('./lib/api').ProjectFolder[]>([])
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [newFolderErr, setNewFolderErr] = useState('')
  const [newFolderConflictId, setNewFolderConflictId] = useState<string | null>(null)
  const folderSeqRef = useRef(0)

  // Real-time notifications & SSE live stream state
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [toasts, setToasts] = useState<AppNotification[]>([])
  const [sseConnected, setSseConnected] = useState(false)
  const [muted, setMuted] = useState(() => localStorage.getItem('shareitup_muted') === '1')
  const teamIdRef = useRef(teamId)
  teamIdRef.current = teamId
  const activeTrackRef = useRef(activeTrackId)
  activeTrackRef.current = activeTrackId
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  const currentProjectId = activeTrackId || tracks[0]?.id || ''

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((v) => !v)
      } else if (e.key === 'Escape') {
        setSearchOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('shareitup_theme', dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setUser(u)
        const savedLoc = localStorage.getItem('shareitup_locale')
        if (!savedLoc && u.locale) setLocale(u.locale)
      })
      .catch(() => {})
      .finally(() => setBooted(true))
  }, [])

  // Load active book/goal snapshot + schedule for Unified Sidebar chapter tree & progress subtitle
  useEffect(() => {
    if (!currentProjectId || !user) {
      setActiveSnap(null)
      setActiveSched(null)
      return
    }
    let cancelled = false
    Promise.all([
      api.trackSnapshot(currentProjectId).catch(() => null),
      api.schedule(currentProjectId).catch(() => null),
    ]).then(([sn, sc]) => {
      if (cancelled) return
      setActiveSnap(sn)
      setActiveSched(sc)
    })
    return () => {
      cancelled = true
    }
  }, [currentProjectId, trackRefreshTick, tracks, user?.id])

  useEffect(() => {
    if (!teamId || !currentProjectId) {
      setProjectFolders([])
      return
    }
    const seq = ++folderSeqRef.current
    api
      .folders(teamId, currentProjectId)
      .then((list) => {
        if (seq === folderSeqRef.current) setProjectFolders(list || [])
      })
      .catch(() => {
        if (seq === folderSeqRef.current) setProjectFolders([])
      })
  }, [teamId, currentProjectId, trackRefreshTick])

  useEffect(() => {
    if (!searchOpen || !teamId) return
    const seq = ++searchSeqRef.current
    const ctrl = new AbortController()
    setSearchLoading(true)
    setSearchError('')
    const timer = window.setTimeout(() => {
      api
        .searchNotes({ teamId, q: searchQ, limit: 30 }, { signal: ctrl.signal })
        .then((res) => {
          if (seq !== searchSeqRef.current) return
          const mapped: Note[] = (res.results || []).map((r) => ({
            id: r.id,
            team_id: teamId,
            author_id: '',
            author_name: '',
            collection: r.path || 'General',
            track_id: r.track_id,
            item_id: r.item_id,
            title: r.title,
            markdown: r.snippet,
            visibility: 'team',
            links: [],
            revision_count: r.rev_num || 1,
            latest_rev_num: r.rev_num || 1,
            last_added: 0,
            last_removed: 0,
            updated_at: r.updated_at,
          }))
          setSearchNotes(mapped)
        })
        .catch((err) => {
          if (ctrl.signal.aborted || seq !== searchSeqRef.current) return
          setSearchError(err instanceof Error ? err.message : t('searchError'))
        })
        .finally(() => {
          if (seq === searchSeqRef.current) setSearchLoading(false)
        })
    }, 200)
    return () => {
      window.clearTimeout(timer)
      ctrl.abort()
    }
  }, [searchOpen, searchQ, teamId])

  useEffect(() => {
    setSearchNotes([])
    setSearchError('')
  }, [teamId])

  const loadWorkspace = async (selectedTeam?: string) => {
    const [ts, invs, notifs, cal] = await Promise.all([
      api.teams(),
      api.invites().catch(() => []),
      api.notifications().catch(() => []),
      api.calendar().catch(() => null),
    ])
    setTeams(ts)
    setInvites(invs)
    setNotifications(notifs)
    if (cal) setCalendar(cal)
    const validSelected = selectedTeam && ts.some((x) => x.id === selectedTeam) ? selectedTeam : ''
    const validCurrent = teamIdRef.current && ts.some((x) => x.id === teamIdRef.current) ? teamIdRef.current : ''
    const tid = validSelected || validCurrent || ts[0]?.id || ''
    setTeamId(tid)
    teamIdRef.current = tid
    if (tid) {
      const [trs, act, nts] = await Promise.all([
        api.tracks(tid),
        api.activity(tid).catch(() => []),
        api.notes(tid).catch(() => []),
      ])
      setTracks(trs)
      setActivity(act)
      setVaultNotes(nts)
      if (!activeTrackRef.current && trs[0]?.id) {
        setActiveTrackId(trs[0].id)
        activeTrackRef.current = trs[0].id
      } else if (activeTrackRef.current && !trs.some((x) => x.id === activeTrackRef.current)) {
        const fallback = trs[0]?.id || ''
        setActiveTrackId(fallback)
        activeTrackRef.current = fallback
      }
    } else {
      setTracks([])
      setActivity([])
      setVaultNotes([])
    }
  }

  const resetWorkspace = () => {
    setTeams([])
    setTeamId('')
    teamIdRef.current = ''
    setTracks([])
    setVaultNotes([])
    setActivity([])
    setInvites([])
    setNotifications([])
    setToasts([])
    setActiveTrackId('')
    activeTrackRef.current = ''
    setActiveItemId(undefined)
    setActiveTrackNoteId(undefined)
    setActiveFocusItemId(undefined)
    setOpenNoteId(undefined)
    setPage('home')
  }

  useEffect(() => {
    if (!user) {
      resetWorkspace()
      return
    }
    resetWorkspace()
    const m = window.location.pathname.match(/^\/join\/([A-Za-z0-9_-]+)$/)
    if (m) {
      api
        .joinTeam(m[1])
        .then((joined) => {
          window.history.replaceState({}, '', '/')
          return loadWorkspace(joined.id)
        })
        .catch(() => {
          window.history.replaceState({}, '', '/')
          return loadWorkspace()
        })
    } else {
      loadWorkspace()
    }
  }, [user?.id])

  // Real-time SSE notification & workspace sync stream
  useEffect(() => {
    if (!user) return
    const es = new EventSource('/api/v1/events')
    let refreshTimer: number | null = null
    let pendingInviteRefresh = false
    let pendingTrackRefresh = false

    const scheduleCoalescedRefresh = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null
        const tid = teamIdRef.current
        if (pendingInviteRefresh) {
          pendingInviteRefresh = false
          api.invites().then(setInvites).catch(() => {})
        }
        if (tid) {
          api.tracks(tid).then(setTracks).catch(() => {})
          api.activity(tid).then(setActivity).catch(() => {})
          api.notes(tid).then(setVaultNotes).catch(() => {})
        }
        if (pendingTrackRefresh) {
          pendingTrackRefresh = false
          setTrackRefreshTick((v) => v + 1)
        }
      }, 600)
    }

    es.addEventListener('connected', () => setSseConnected(true))
    es.onopen = () => setSseConnected(true)
    es.onerror = () => setSseConnected(false)
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.event === 'notification' && msg.notification) {
          const notif: AppNotification = msg.notification
          setNotifications((prev) => (prev.some((x) => x.id === notif.id) ? prev : [notif, ...prev].slice(0, 60)))
          setToasts((prev) => (prev.some((x) => x.id === notif.id) ? prev : [notif, ...prev].slice(0, 4)))
          if (!mutedRef.current) playNotificationChime()
          window.setTimeout(() => {
            setToasts((prev) => prev.filter((x) => x.id !== notif.id))
          }, 6500)

          if (notif.kind === 'invite') pendingInviteRefresh = true
          if (notif.track_id && notif.track_id === activeTrackRef.current) pendingTrackRefresh = true
          scheduleCoalescedRefresh()
        }
      } catch {
        // ignore parse errors
      }
    }
    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer)
      es.close()
      setSseConnected(false)
    }
  }, [user?.id])

  if (!booted) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-[var(--text-tertiary)] bg-[var(--bg-canvas)]">
        ShareItUp…
      </div>
    )
  }
  if (!user) return <AuthPage onAuth={(u) => setUser(u)} />

  const pendingInvites = invites.filter((i) => i.status === 'pending')
  const activeTeam = teams.find((x) => x.id === teamId)
  const activeTeamName = activeTeam?.name || 'ShareItUp'
  const activeTeamRole = activeTeam?.my_role || 'editor'
  const currentProject = tracks.find((tr) => tr.id === currentProjectId) || tracks[0]

  const go = (p: Page) => {
    if (p === 'library') setOpenNoteId(undefined)
    setPage(p)
    setDrawerOpen(false)
  }

  const openTrack = (
    id: string,
    opts?: {
      itemId?: string
      noteId?: string
      focusItemId?: string
      subTab?: 'schedule' | 'items' | 'freetime'
    },
  ) => {
    setActiveTrackId(id)
    activeTrackRef.current = id
    setActiveItemId(opts?.itemId)
    setActiveTrackNoteId(opts?.noteId)
    setActiveFocusItemId(opts?.focusItemId)
    setActiveSubTab(opts?.subTab || 'schedule')
    setTrackNavNonce((n) => n + 1)
    setPage('track')
    setDrawerOpen(false)
  }

  const openVaultNote = (noteId: string) => {
    setOpenNoteId(noteId)
    setPage('library')
    setDrawerOpen(false)
  }

  const toggleMute = () => {
    setMuted((m) => {
      const next = !m
      localStorage.setItem('shareitup_muted', next ? '1' : '0')
      return next
    })
  }

  const handleMarkNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
    api.markNotificationRead(id).catch(() => {})
  }

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    api.markAllNotificationsRead().catch(() => {})
  }

  const handleOpenNotification = (n: AppNotification) => {
    if (!n.is_read) handleMarkNotificationRead(n.id)
    if (n.kind === 'invite') {
      go('invites')
      return
    }
    if (n.track_id) {
      openTrack(n.track_id, { itemId: n.item_id, noteId: n.note_id })
      return
    }
    if (n.note_id) {
      openVaultNote(n.note_id)
    }
  }

  const handleRespondInviteFromNotif = async (
    inviteId: string,
    action: 'accepted' | 'declined',
    notifId: string,
    trackId?: string,
  ) => {
    try {
      await api.respondInvite(inviteId, action)
      handleMarkNotificationRead(notifId)
      await loadWorkspace(teamId)
      if (action === 'accepted' && trackId) {
        openTrack(trackId)
      }
    } catch {
      // ignore if already responded
    }
  }

  const createTeam = async (e: React.FormEvent) => {
    e.preventDefault()
    const tm = await api.createTeam(teamName)
    setTeamName('')
    setShowNewTeam(false)
    await loadWorkspace(tm.id)
  }

  const onLocaleChange = (l: Locale) => {
    setUser((u) => (u ? { ...u, locale: l } : u))
    api.setLocale(l).catch(() => {})
  }

  // Group active book's chapters for the Unified Sidebar tree (matches Figma 5:51)
  const chapterGroups: { name: string; items: NonNullable<TrackSnapshot['items']> }[] = []
  if (activeSnap?.items) {
    const map = new Map<string, NonNullable<TrackSnapshot['items']>>()
    for (const it of activeSnap.items) {
      const g = it.group_name || currentProject?.title || t('items')
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(it)
    }
    for (const [name, items] of map.entries()) {
      chapterGroups.push({ name, items })
    }
  }

  const todayAvailHours =
    activeSched?.today_available ??
    (calendar ? calendar.weekly_hours[['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()]] ?? 2 : 2)

  // =========================================================================
  // SINGLE UNIFIED 264px SIDEBAR (matches Figma 5:11 Light & 8:11 Dark)
  // =========================================================================
  const unifiedSidebar = (
    <div className="flex flex-col h-full p-4 select-none bg-[var(--bg-sidebar)] text-[var(--text-secondary)] justify-between gap-4">
      <div className="flex flex-col min-h-0 flex-1 gap-3">
        {/* 1. Active Book / Goal Switcher Card (matches Figma 5:13) */}
        <div className="rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <BookOpen size={15} />
            </div>
            <div className="min-w-0 flex-1">
              {tracks.length > 0 ? (
                <select
                  value={currentProjectId}
                  onChange={(e) => {
                    const id = e.target.value
                    if (id === '__new__') {
                      setShowNewTrack(true)
                      return
                    }
                    setActiveTrackId(id)
                    activeTrackRef.current = id
                    if (page === 'home') {
                      setTodayFilterTrackId(id)
                    } else {
                      openTrack(id)
                    }
                  }}
                  className="w-full bg-transparent text-[13px] font-semibold text-[var(--text-primary)] outline-none truncate cursor-pointer"
                >
                  {tracks.map((tr) => (
                    <option key={tr.id} value={tr.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {tr.title}
                    </option>
                  ))}
                  <option value="__new__" className="bg-[var(--bg-surface)] text-[var(--accent-text)]">
                    {t('newBookOrGoalBtn')}
                  </option>
                </select>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNewTrack(true)}
                  className="text-left text-[13px] font-semibold text-[var(--text-primary)] truncate block w-full"
                >
                  {activeTeamName}
                </button>
              )}
              <div className="font-mono text-[11px] text-[var(--text-tertiary)] truncate">
                {activeSched && activeSched.total_units && currentProject
                  ? `${fmtUnitNum(activeSched.completed_units)} / ${fmtUnitNum(activeSched.total_units)} ${unitShort(currentProject.planning_unit, locale)} · ${currentProject.my_progress}%`
                  : currentProject
                    ? `${currentProject.item_count} · ${currentProject.my_progress}%`
                    : t('newBookOrGoalBtn')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              title={dark ? t('lightTheme') : t('darkTheme')}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              {dark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <NotificationBell
              notifications={notifications}
              connected={sseConnected}
              muted={muted}
              onToggleMute={toggleMute}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllRead}
              onOpen={handleOpenNotification}
              onRespondInvite={handleRespondInviteFromNotif}
              align="left"
            />
          </div>
        </div>

        {/* 2. Quick Search Field (matches Figma 5:22) */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="w-full px-3 py-2 rounded-[9px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-tertiary)] transition-colors shrink-0"
        >
          <span className="flex items-center gap-2 truncate">
            <Search size={14} className="shrink-0" />
            <span className="truncate">{t('searchChaptersNotes')}</span>
          </span>
          <span className="font-mono text-[11px] shrink-0">⌘K</span>
        </button>

        {/* 3. Primary 3-Screen Navigation (matches Figma 5:28) */}
        <div className="space-y-1 shrink-0">
          <button
            type="button"
            onClick={() => go('home')}
            className={`w-full px-2.5 py-2 rounded-[9px] flex items-center justify-between gap-2 text-[13px] transition-colors ${
              page === 'home'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Sparkles size={15} className="shrink-0" />
              <span className="truncate">{t('navToday3')}</span>
            </span>
            <span
              className={`font-mono text-[11px] shrink-0 ${
                page === 'home' ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              {todayAvailHours > 0 ? formatDurationHuman(todayAvailHours, locale) : '0'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (currentProjectId) {
                openTrack(currentProjectId, { subTab: 'schedule' })
              } else {
                go('tracks')
              }
            }}
            className={`w-full px-2.5 py-2 rounded-[9px] flex items-center justify-between gap-2 text-[13px] transition-colors ${
              page === 'track'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Calendar size={15} className="shrink-0" />
              <span className="truncate">{t('navPlanTime3')}</span>
            </span>
            <span
              className={`font-mono text-[11px] shrink-0 ${
                page === 'track' ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              {formatDateShort(activeSched?.projected_finish || currentProject?.due_date, locale)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => go('tracks')}
            className={`w-full px-2.5 py-2 rounded-[9px] flex items-center justify-between gap-2 text-[13px] transition-colors ${
              page === 'tracks'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Layers size={15} className="shrink-0" />
              <span className="truncate">{t('navAllGoals3')}</span>
            </span>
            <span
              className={`font-mono text-[11px] shrink-0 ${
                page === 'tracks' ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              {tracks.length}
            </span>
          </button>
        </div>

        <hr className="border-0 border-t border-[var(--border-default)] shrink-0" />

        {/* 4. Scrollable Chapter & Vault Notes Tree (matches Figma 5:48) */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-[var(--text-tertiary)] uppercase">
              {t('bookNotesHeader')}
            </span>
            <div className="flex items-center gap-1">
              {currentProjectId && (
                <button
                  type="button"
                  onClick={() => {
                    setNewFolderErr('')
                    setNewFolderConflictId(null)
                    setNewFolderOpen(true)
                  }}
                  title={t('newFolder')}
                  className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                >
                  <Folder size={12} />
                </button>
              )}
              <button
                type="button"
                onClick={() => go('library')}
                className="text-[11.5px] font-medium text-[var(--accent-text)] hover:underline"
              >
                {t('newNoteShort')}
              </button>
            </div>
          </div>

          {/* Active Book Chapters with ✓ / ● / ○ status — 1-click opens Split Focus Note! */}
          {chapterGroups.map((grp) => {
            const collapsed = !!collapsedFolders[`grp:${grp.name}`]
            return (
              <div key={grp.name} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setCollapsedFolders((prev) => ({ ...prev, [`grp:${grp.name}`]: !collapsed }))}
                  className="w-full py-1 px-1 rounded-md flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {collapsed ? <ChevronRight size={13} className="shrink-0" /> : <ChevronDown size={13} className="shrink-0" />}
                  <span className="truncate text-left">{grp.name}</span>
                </button>
                {!collapsed &&
                  grp.items.map((it) => {
                    const done = it.my_percent >= 100
                    const inProg = !done && (it.my_percent > 0 || activeSched?.todays_focus?.[0]?.item_id === it.id)
                    const isFocused = page === 'track' && activeFocusItemId === it.id
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => openTrack(currentProjectId, { focusItemId: it.id })}
                        className={`w-full pl-5 pr-2 py-1.5 rounded-[7px] flex items-center gap-2 text-[12.5px] text-left transition-colors ${
                          isFocused
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span
                          className={`text-[11px] shrink-0 ${
                            done
                              ? 'text-[var(--success)]'
                              : inProg
                                ? 'text-[var(--accent-text)]'
                                : 'text-[var(--text-tertiary)]'
                          }`}
                        >
                          {done ? '✓' : inProg ? '●' : '○'}
                        </span>
                        <span className="truncate">{it.title}</span>
                      </button>
                    )
                  })}
              </div>
            )
          })}

          {/* Project Folders */}
          {projectFolders.map((pf) => {
            const pfNotes = vaultNotes.filter((n) => n.folder_id === pf.id)
            const collapsed = !!collapsedFolders[pf.id]
            return (
              <div key={pf.id}>
                <button
                  type="button"
                  onClick={() => setCollapsedFolders((prev) => ({ ...prev, [pf.id]: !collapsed }))}
                  className="w-full py-1.5 px-1.5 rounded-md flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <Folder size={13} className="shrink-0" />
                  <span className="truncate flex-1 text-left">{pf.name}</span>
                </button>
                {!collapsed &&
                  pfNotes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => openVaultNote(n.id)}
                      className={`w-full pl-6 pr-2 py-1.5 rounded-[7px] flex items-center gap-2 text-[12.5px] text-left ${
                        page === 'library' && openNoteId === n.id
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65'
                      }`}
                    >
                      <FileText size={13} className="shrink-0" />
                      <span className="truncate">{n.title}</span>
                    </button>
                  ))}
              </div>
            )
          })}

          {/* Secondary Knowledge / Graph / Invites Links (quiet, uncluttered) */}
          <div className="pt-2 mt-2 border-t border-[var(--border-default)] space-y-0.5">
            <button
              type="button"
              onClick={() => go('library')}
              className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-[12.5px] ${
                page === 'library' && !openNoteId
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <BookOpen size={14} className="shrink-0" />
                <span className="truncate">{t('knowledgeBase')}</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--text-tertiary)]">{vaultNotes.length}</span>
            </button>
            <button
              type="button"
              onClick={() => go('graph')}
              className={`w-full px-2 py-1.5 rounded-[7px] flex items-center gap-2 text-[12.5px] ${
                page === 'graph'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65'
              }`}
            >
              <Share2 size={14} className="shrink-0" />
              <span className="truncate">{t('graph')}</span>
            </button>
            <button
              type="button"
              onClick={() => go('profile')}
              className={`w-full px-2 py-1.5 rounded-[7px] flex items-center gap-2 text-[12.5px] ${
                page === 'profile'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65'
              }`}
            >
              <Gauge size={14} className="shrink-0" />
              <span className="truncate">{t('planningProfile')}</span>
            </button>
            {pendingInvites.length > 0 && (
              <button
                type="button"
                onClick={() => go('invites')}
                className="w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-[12.5px] bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold"
              >
                <span className="flex items-center gap-2 truncate">
                  <Mail size={14} className="shrink-0" />
                  <span className="truncate">{t('invitations')}</span>
                </span>
                <span className="font-mono text-[11px]">{pendingInvites.length}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 5. Sidebar Bottom: + New Book or Goal CTA + Profile & Language Pill (matches Figma 5:60) */}
      <div className="space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => setShowNewTrack(true)}
          className="w-full py-2.5 px-3 rounded-[9px] bg-[var(--accent-soft)] hover:opacity-90 text-[var(--accent-text)] text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-opacity"
        >
          <span>{t('newBookOrGoalBtn')}</span>
        </button>

        {teams.length > 1 && (
          <div className="flex items-center gap-1.5 px-1 text-xs">
            <select
              value={teamId}
              onChange={(e) => loadWorkspace(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-[var(--text-tertiary)] outline-none truncate"
            >
              {teams.map((tm) => (
                <option key={tm.id} value={tm.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                  {tm.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNewTeam(true)}
              title={t('createTeam')}
              className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)]"
            >
              <Plus size={12} />
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-0.5">
          <button
            type="button"
            onClick={() => go('settings')}
            className="flex items-center gap-2 min-w-0 hover:text-[var(--text-primary)] transition-colors"
          >
            <Avatar name={user.name} src={user.avatar_url} color={user.avatar_color} size={24} />
            <span className="text-[12.5px] font-medium truncate max-w-[95px]">{user.name.split(' ')[0]}</span>
            <Settings size={13} className="text-[var(--text-tertiary)] shrink-0" />
          </button>
          <LangSwitcher onChange={onLocaleChange} />
        </div>
      </div>
    </div>
  )

  return (
    <div className="h-[100dvh] flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop / Tablet Unified 264px Sidebar (replaces old 49px rail + 246px sidebar + browser tab bar!) */}
      <aside className="hidden md:block w-[264px] shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-default)]">
        {unifiedSidebar}
      </aside>

      {/* Mobile Slide-over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden bg-black/45" onClick={() => setDrawerOpen(false)}>
          <div
            className="w-[276px] max-w-[86vw] h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-default)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {unifiedSidebar}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Mobile Top Bar (< md, matches Figma 9:10) */}
        <header className="md:hidden h-12 px-4 border-b border-[var(--border-default)] flex items-center justify-between bg-[var(--bg-canvas)] shrink-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[12px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 max-w-[190px]"
          >
            <PanelLeft size={14} className="text-[var(--accent-text)] shrink-0" />
            <span className="truncate">
              {currentProject ? `${currentProject.title} · ${currentProject.my_progress}%` : activeTeamName}
            </span>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              {dark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <NotificationBell
              notifications={notifications}
              connected={sseConnected}
              muted={muted}
              onToggleMute={toggleMute}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllRead}
              onOpen={handleOpenNotification}
              onRespondInvite={handleRespondInviteFromNotif}
              align="right"
            />
            <button
              type="button"
              onClick={() => setShowNewTrack(true)}
              className="h-7 px-2.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus size={13} />
            </button>
          </div>
        </header>

        {/* Active Screen */}
        <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {page === 'home' && (
            <TodayCockpitPage
              tracks={tracks}
              selectedFilterTrackId={todayFilterTrackId}
              onSelectFilter={setTodayFilterTrackId}
              activity={activity}
              onOpenTrackPlan={(id) => openTrack(id, { subTab: 'schedule' })}
              onOpenChapterFocusNote={(opts) => openTrack(opts.trackId, { focusItemId: opts.itemId })}
              onOpenNewPlanModal={() => setShowNewTrack(true)}
              onProgressSaved={() => {
                setTrackRefreshTick((v) => v + 1)
                void loadWorkspace(teamId)
              }}
            />
          )}

          {page === 'tracks' && (
            <GoalsAndRhythmPage
              tracks={tracks}
              onOpenTrack={(id) => openTrack(id, { subTab: 'schedule' })}
              onOpenNewPlanModal={() => setShowNewTrack(true)}
              onCalendarUpdated={() => {
                setTrackRefreshTick((v) => v + 1)
                void loadWorkspace(teamId)
              }}
            />
          )}

          {page === 'track' && currentProjectId && (
            <TrackDetailPage
              trackId={currentProjectId}
              teamId={teamId}
              currentUserId={user.id}
              userName={user.name}
              initialItemId={activeItemId}
              initialNoteId={activeTrackNoteId}
              initialFocusItemId={activeFocusItemId}
              initialSubTab={activeSubTab}
              navNonce={trackNavNonce}
              refreshSignal={trackRefreshTick}
              onBack={() => go('tracks')}
              onWorkspaceChanged={() => {
                setTrackRefreshTick((v) => v + 1)
                void loadWorkspace(teamId)
              }}
            />
          )}

          {page === 'invites' && (
            <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-3xl space-y-4">
              <h1 className="text-xl md:text-2xl font-bold">{t('pendingInvites')}</h1>
              {pendingInvites.length === 0 ? (
                <p className="text-sm text-[var(--text-tertiary)]">{t('noInvites')}</p>
              ) : (
                pendingInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-base">{inv.track_title}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {t('invitedBy')} {inv.inviter_name}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondInvite(inv.id, 'declined')
                            await loadWorkspace(teamId)
                          }}
                          className="flex-1 sm:flex-none h-8 px-3 rounded-lg border border-[var(--border-strong)] text-xs font-medium inline-flex items-center justify-center gap-1"
                        >
                          <X size={14} /> {t('decline')}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondInvite(inv.id, 'accepted')
                            await loadWorkspace(teamId)
                            openTrack(inv.track_id)
                          }}
                          className="flex-1 sm:flex-none h-8 px-3 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center justify-center gap-1"
                        >
                          <Check size={14} /> {t('accept')}
                        </button>
                      </div>
                    </div>
                    {inv.message && (
                      <p className="text-sm text-[var(--text-secondary)] p-3 rounded-lg bg-[var(--bg-subtle)]">
                        {inv.message}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {page === 'library' && (
            <LibraryAndEditorPage
              teamId={teamId}
              myRole={activeTeamRole}
              initialNoteId={openNoteId}
              userName={user.name}
            />
          )}
          {page === 'graph' && <GraphPage teamId={teamId} onOpenNote={(id) => openVaultNote(id)} />}
          {page === 'profile' && <PlanningProfilePage />}
          {page === 'settings' && (
            <SettingsPage
              teamId={teamId}
              user={user}
              dark={dark}
              onToggleDark={setDark}
              onUserUpdate={setUser}
              onTeamsChanged={(preferred) => loadWorkspace(preferred)}
              onSignedOut={() => setUser(null)}
            />
          )}
        </main>

        {/* Mobile Bottom Tab Bar (< md, 4 thumb-friendly pills matching Figma 9:10–9:158) */}
        <nav className="md:hidden h-14 px-2 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] grid grid-cols-4 items-center gap-1 shrink-0">
          {(
            [
              ['home', t('navToday3'), () => go('home'), page === 'home'],
              [
                'plan',
                t('schedule'),
                () => (currentProjectId ? openTrack(currentProjectId, { subTab: 'schedule' }) : go('tracks')),
                page === 'track',
              ],
              ['notes', t('notes'), () => go('library'), page === 'library'],
              ['goals', t('navAllGoals3'), () => go('tracks'), page === 'tracks' || page === 'profile'],
            ] as const
          ).map(([key, lbl, fn, active]) => (
            <button
              key={key}
              type="button"
              onClick={fn}
              className={`py-1.5 px-2 rounded-full text-[11.5px] font-medium truncate transition-colors ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                  : 'text-[var(--text-tertiary)]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </nav>
      </div>

      {/* Two-Column Blueprint Studio Modal: Create New Book, Course, or Goal Plan */}
      {showNewTrack && (
        <BlueprintImporterModal
          teamId={teamId}
          calendar={calendar}
          onClose={() => setShowNewTrack(false)}
          onCreatedTrack={async (created) => {
            await loadWorkspace(teamId)
            openTrack(created.id, { subTab: 'schedule' })
          }}
        />
      )}

      {/* Modal: New Project Folder */}
      {newFolderOpen && (
        <Modal title={t('newFolder')} onClose={() => setNewFolderOpen(false)} size="md">
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const trimmed = newFolderName.trim()
              if (!trimmed) {
                setNewFolderErr(t('enterFolderName'))
                return
              }
              setNewFolderErr('')
              setNewFolderConflictId(null)
              try {
                const created = await api.createFolder({ team_id: teamId, track_id: currentProjectId, name: trimmed })
                setProjectFolders((prev) => [...prev, created])
                setNewFolderName('')
                setNewFolderOpen(false)
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : t('failedCreateFolder')
                setNewFolderErr(msg)
                const match = projectFolders.find((f) => f.normalized_name === trimmed.toLowerCase())
                if (match) setNewFolderConflictId(match.id)
              }
            }}
            className="space-y-3"
          >
            <div className="text-[13px] text-[var(--text-secondary)]">
              {currentProject?.title || activeTeamName}
            </div>
            <input
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={t('folderNamePlaceholder')}
              className="w-full h-9 px-3 rounded-lg border border-[var(--border-default)] focus:border-[var(--accent)] bg-[var(--bg-canvas)] text-[13px] outline-none"
            />
            {newFolderErr && (
              <div className="text-xs text-[var(--danger)] flex items-center justify-between gap-2">
                <span>{newFolderErr}</span>
                {newFolderConflictId && (
                  <button
                    type="button"
                    onClick={() => {
                      setCollapsedFolders((prev) => ({ ...prev, [newFolderConflictId]: false }))
                      setNewFolderOpen(false)
                    }}
                    className="text-[var(--accent-text)] underline"
                  >
                    {t('open')}
                  </button>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="h-8 px-3 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium"
              >
                {t('create')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: ⌘K Search */}
      {searchOpen && (() => {
        const filteredTracks = tracks.filter((tr) => tr.title.toLowerCase().includes(searchQ.toLowerCase()))
        const showTracks = searchScope === 'all' || searchScope === 'tracks'
        const showNotes = searchScope === 'all' || searchScope === 'notes'
        const previewNote = searchNotes[0] || null
        return (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center ui-overlay pt-[9vh] p-4"
            onClick={() => setSearchOpen(false)}
          >
            <div
              className="w-full max-w-[780px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)] shadow-[var(--shadow-modal)] overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 h-14 flex items-center gap-3 border-b border-[var(--border-default)]">
                <input
                  autoFocus
                  role="combobox"
                  aria-expanded="true"
                  aria-label={t('searchPlaceholder')}
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder={t('searchAllPlaceholder')}
                  className="flex-1 bg-transparent text-[17px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] px-1.5 py-0.5 rounded"
                >
                  Esc
                </button>
              </div>

              <div className="px-6 py-3 border-b border-[var(--border-default)] flex items-center gap-4 flex-wrap text-[13px]">
                <span className="px-3 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium text-xs">
                  {t('entireTeam')}
                </span>
                {(
                  [
                    ['all', t('filterAll')],
                    ['notes', t('filterNotes')],
                    ['tracks', t('filterProjects')],
                  ] as const
                ).map(([sc, lbl]) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setSearchScope(sc)}
                    className={`text-[13px] transition-colors ${
                      searchScope === sc
                        ? 'text-[var(--accent-text)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="grid md:grid-cols-[1.2fr_1fr] min-h-[300px] max-h-[420px]">
                <div
                  role="listbox"
                  aria-label={t('searchPlaceholder')}
                  className="overflow-y-auto p-4 space-y-2 border-r border-[var(--border-default)]"
                >
                  {searchError && (
                    <div className="px-3 py-2.5 rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] text-xs flex items-center justify-between gap-2">
                      <span>{searchError}</span>
                      <button
                        type="button"
                        onClick={() => setSearchQ((q) => q + '')}
                        className="px-2 py-1 rounded-md bg-[var(--bg-canvas)] text-[var(--text-primary)] font-medium"
                      >
                        {t('retry')}
                      </button>
                    </div>
                  )}
                  {searchLoading && (
                    <div className="px-2 py-1 text-xs text-[var(--text-tertiary)]">{t('searching')}</div>
                  )}
                  {showNotes && (
                    <div>
                      <div className="px-2 pb-1.5 text-xs text-[var(--text-tertiary)]">
                        {searchQ.trim() ? `${searchNotes.length} ${t('resultsCount')}` : t('recent')}
                      </div>
                      {searchNotes.length === 0 && !searchLoading ? (
                        <div className="px-2 py-3 text-xs text-[var(--text-tertiary)]">{t('nothingFound')}</div>
                      ) : (
                        <div className="space-y-1">
                          {searchNotes.map((n, idx) => (
                            <button
                              key={n.id}
                              role="option"
                              aria-selected={idx === 0 && !!searchQ}
                              onClick={() => {
                                setSearchOpen(false)
                                openVaultNote(n.id)
                              }}
                              className={`w-full px-3 py-2.5 rounded-xl text-left transition-colors ${
                                idx === 0 ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-sidebar)]'
                              }`}
                            >
                              <div
                                className={`text-[14px] font-semibold truncate ${
                                  idx === 0 ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
                                }`}
                              >
                                {n.title}
                              </div>
                              <div className="text-[12px] text-[var(--text-tertiary)] truncate mt-0.5">
                                {t('noteLabel')} / {n.collection || t('generalFolder')}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {showTracks && filteredTracks.length > 0 && (
                    <div className="pt-2">
                      <div className="px-2 pb-1.5 text-xs text-[var(--text-tertiary)]">{t('filterProjects')}</div>
                      <div className="space-y-1">
                        {filteredTracks.map((tr) => (
                          <button
                            key={tr.id}
                            role="option"
                            onClick={() => {
                              setSearchOpen(false)
                              openTrack(tr.id)
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-[var(--bg-sidebar)] text-left"
                          >
                            <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">{tr.title}</div>
                            <div className="text-[12px] text-[var(--text-tertiary)]">
                              {t('projectLabel')} · {tr.my_progress}%
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="hidden md:flex flex-col p-5 bg-[var(--bg-canvas)] overflow-y-auto">
                  <div className="text-xs text-[var(--text-tertiary)] mb-3">{t('preview')}</div>
                  {previewNote ? (
                    <div className="space-y-3 flex-1">
                      <div className="text-[15px] font-bold text-[var(--text-primary)]">{previewNote.title}</div>
                      <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed line-clamp-6">
                        {previewNote.markdown || t('emptyNote')}
                      </p>
                      <div className="text-xs text-[var(--text-tertiary)] pt-2">
                        {new Date(previewNote.updated_at).toLocaleString()}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchOpen(false)
                          openVaultNote(previewNote.id)
                        }}
                        className="text-[13px] font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 pt-1"
                      >
                        {t('openNoteAction')}
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-tertiary)]">{t('selectResultPreview')}</div>
                  )}
                </div>
              </div>

              <div className="px-6 h-11 border-t border-[var(--border-default)] flex items-center justify-between text-xs text-[var(--text-tertiary)]">
                <div className="flex items-center gap-4">
                  <span>{t('navSelectHint')}</span>
                  <span>{t('navOpenHint')}</span>
                </div>
                <span className="text-[var(--accent-text)] font-medium">{t('commandsHint')}</span>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Modal: New Team */}
      {showNewTeam && (
        <Modal
          noBodyPadding
          eyebrow={<span className="font-medium text-[var(--text-secondary)]">{t('createTeam')}</span>}
          onClose={() => setShowNewTeam(false)}
        >
          <form onSubmit={createTeam} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-5">
              <input
                required
                autoFocus
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder={t('teamNamePlaceholder')}
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />
            </div>
            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewTeam(false)}
                className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                {t('cancel')}
              </button>
              <button className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5">
                <span>{t('create')}</span>
                <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Floating Live Notifications Toast Stack */}
      <LiveToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))}
        onOpen={handleOpenNotification}
        onRespondInvite={handleRespondInviteFromNotif}
      />
    </div>
  )
}
