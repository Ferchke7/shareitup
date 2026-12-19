import React, { useEffect, useRef, useState } from 'react'
import {
  Home,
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
  LogOut,
  Check,
  X,
  PanelLeft,
  Search,
  FileText,
  Sparkles,
  Folder,
  ChevronDown,
  ChevronRight,
  Terminal,
} from 'lucide-react'
import { api, AppNotification, Note, NoteCategory, PlanTemplate, ProgressChange, Team, Track, TrackInvite, User } from './lib/api'
import { Locale, useI18n } from './i18n'
import { Avatar, Badge, Kbd, LangSwitcher, Modal, ProgressBar, ProgressRing } from './components/UI'
import { LiveToastStack, NotificationBell, playNotificationChime } from './components/NotificationCenter'
import { AuthPage } from './pages/AuthPage'
import { TrackDetailPage } from './pages/TrackDetailPage'
import { LibraryAndEditorPage } from './pages/LibraryAndEditorPage'
import { PlanningProfilePage } from './pages/PlanningProfilePage'
import { SettingsPage } from './pages/SettingsPage'
import { GraphPage } from './pages/GraphPage'

type Page = 'home' | 'tracks' | 'track' | 'invites' | 'library' | 'graph' | 'profile' | 'settings'

interface WorkspaceTab {
  key: string
  page: Page
  title: string
  trackId?: string
  noteId?: string
}

export default function App() {
  const { t, setLocale } = useI18n()
  const [user, setUser] = useState<User | null>(null)
  const [booted, setBooted] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('shareitup_theme') !== 'light')

  const [teams, setTeams] = useState<Team[]>([])
  const [teamId, setTeamId] = useState('')
  const [tracks, setTracks] = useState<Track[]>([])
  const [vaultCategories, setVaultCategories] = useState<NoteCategory[]>([])
  const [vaultNotes, setVaultNotes] = useState<Note[]>([])
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [treeFilter, setTreeFilter] = useState('')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [openTabs, setOpenTabs] = useState<WorkspaceTab[]>([{ key: 'home', page: 'home', title: 'Home' }])
  const [activity, setActivity] = useState<ProgressChange[]>([])
  const [invites, setInvites] = useState<TrackInvite[]>([])

  const [page, setPage] = useState<Page>('home')
  const [activeTrackId, setActiveTrackId] = useState('')
  const [activeItemId, setActiveItemId] = useState<string | undefined>(undefined)
  const [activeTrackNoteId, setActiveTrackNoteId] = useState<string | undefined>(undefined)
  const [trackRefreshTick, setTrackRefreshTick] = useState(0)
  const [openNoteId, setOpenNoteId] = useState<string | undefined>(undefined)
  const [showNewTrack, setShowNewTrack] = useState(false)
  const [showNewTeam, setShowNewTeam] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQ, setSearchQ] = useState('')
  const [searchScope, setSearchScope] = useState<'all' | 'notes' | 'tracks'>('all')
  const [searchNotes, setSearchNotes] = useState<Note[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const searchSeqRef = useRef(0)

  // Project-scoped folders (P0/P1)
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
    if (!teamId || !activeTrackId) {
      setProjectFolders([])
      return
    }
    const seq = ++folderSeqRef.current
    api
      .folders(teamId, activeTrackId)
      .then((list) => {
        if (seq === folderSeqRef.current) setProjectFolders(list || [])
      })
      .catch(() => {
        if (seq === folderSeqRef.current) setProjectFolders([])
      })
  }, [teamId, activeTrackId, trackRefreshTick])

  useEffect(() => {
    if (!searchOpen || !teamId) {
      return
    }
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

  // Clear stale search results immediately when switching teams
  useEffect(() => {
    setSearchNotes([])
    setSearchError('')
  }, [teamId])

  // New track form + 1-click book/goal blueprint templates
  const [trTitle, setTrTitle] = useState('')
  const [trDesc, setTrDesc] = useState('')
  const [trKind, setTrKind] = useState<'together' | 'individual' | 'tasks'>('together')
  const [trUnit, setTrUnit] = useState<'hours' | 'pages' | 'lectures' | 'problems'>('pages')
  const [trDue, setTrDue] = useState('')
  const [trTemplates, setTrTemplates] = useState<PlanTemplate[]>([])
  const [selectedTplId, setSelectedTplId] = useState('')
  const [teamName, setTeamName] = useState('')

  useEffect(() => {
    if (showNewTrack && trTemplates.length === 0) {
      api.templates().then((list) => setTrTemplates(list || [])).catch(() => {})
    }
  }, [showNewTrack])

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

  const loadWorkspace = async (selectedTeam?: string) => {
    const [ts, invs, notifs] = await Promise.all([
      api.teams(),
      api.invites().catch(() => []),
      api.notifications().catch(() => []),
    ])
    setTeams(ts)
    setInvites(invs)
    setNotifications(notifs)
    // Strict tenant isolation on client: NEVER reuse a stale teamId from a previous logged-in user!
    const validSelected = selectedTeam && ts.some((x) => x.id === selectedTeam) ? selectedTeam : ''
    const validCurrent = teamIdRef.current && ts.some((x) => x.id === teamIdRef.current) ? teamIdRef.current : ''
    const tid = validSelected || validCurrent || ts[0]?.id || ''
    setTeamId(tid)
    teamIdRef.current = tid
    if (tid) {
      const [trs, act, cats, nts] = await Promise.all([
        api.tracks(tid),
        api.activity(tid).catch(() => []),
        api.categories(tid).catch(() => []),
        api.notes(tid).catch(() => []),
      ])
      setTracks(trs)
      setActivity(act)
      setVaultCategories(cats)
      setVaultNotes(nts)
    } else {
      setTracks([])
      setActivity([])
      setVaultCategories([])
      setVaultNotes([])
    }
  }

  const resetWorkspace = () => {
    setTeams([])
    setTeamId('')
    teamIdRef.current = ''
    setTracks([])
    setVaultCategories([])
    setVaultNotes([])
    setOpenTabs([{ key: 'home', page: 'home', title: t('home') }])
    setActivity([])
    setInvites([])
    setNotifications([])
    setToasts([])
    setActiveTrackId('')
    activeTrackRef.current = ''
    setActiveItemId(undefined)
    setActiveTrackNoteId(undefined)
    setOpenNoteId(undefined)
    setPage('home')
  }

  useEffect(() => {
    if (!user) {
      resetWorkspace()
      return
    }
    // Always reset prior user's workspace state cleanly when user identity changes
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

  // Real-time SSE notification & workspace sync stream (<50ms delivery, coalesced background refresh)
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

  if (!booted) return <div className="min-h-screen flex items-center justify-center text-sm text-[var(--text-tertiary)]">ShareItUp…</div>
  if (!user) return <AuthPage onAuth={(u) => setUser(u)} />

  const pendingInvites = invites.filter((i) => i.status === 'pending')
  const activeTeam = teams.find((x) => x.id === teamId)
  const activeTeamName = activeTeam?.name || 'ShareItUp'
  const activeTeamRole = activeTeam?.my_role || 'editor'

  const ensureTab = (tab: WorkspaceTab) => {
    setOpenTabs((prev) => {
      const exists = prev.find((x) => x.key === tab.key)
      if (exists) return prev.map((x) => (x.key === tab.key ? { ...x, title: tab.title } : x))
      return [...prev.slice(-6), tab]
    })
  }

  const pageTitle = (p: Page) => {
    if (p === 'home') return t('home')
    if (p === 'tracks') return t('tracks')
    if (p === 'invites') return t('invitations')
    if (p === 'library') return t('library')
    if (p === 'graph') return t('graph')
    if (p === 'profile') return t('planningProfile')
    if (p === 'settings') return t('settings')
    return 'Track'
  }

  const go = (p: Page) => {
    if (p === 'library') setOpenNoteId(undefined)
    setPage(p)
    setDrawerOpen(false)
    ensureTab({ key: p, page: p, title: pageTitle(p) })
  }

  const openTrack = (id: string, opts?: { itemId?: string; noteId?: string }) => {
    setActiveTrackId(id)
    setActiveItemId(opts?.itemId)
    setActiveTrackNoteId(opts?.noteId)
    setPage('track')
    setDrawerOpen(false)
    const tr = tracks.find((x) => x.id === id)
    ensureTab({ key: `track:${id}`, page: 'track', title: tr?.title || 'Track', trackId: id })
  }

  const openVaultNote = (noteId: string, noteTitle?: string) => {
    setOpenNoteId(noteId)
    setPage('library')
    setDrawerOpen(false)
    const found = vaultNotes.find((x) => x.id === noteId)
    ensureTab({ key: `note:${noteId}`, page: 'library', title: noteTitle || found?.title || 'Note', noteId })
  }

  const activateTab = (tb: WorkspaceTab) => {
    if (tb.trackId) {
      openTrack(tb.trackId)
    } else if (tb.noteId) {
      openVaultNote(tb.noteId, tb.title)
    } else {
      go(tb.page)
    }
  }

  const closeTab = (key: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setOpenTabs((prev) => {
      if (prev.length <= 1) return prev
      const idx = prev.findIndex((x) => x.key === key)
      const next = prev.filter((x) => x.key !== key)
      const isActive =
        (page === 'track' && key === `track:${activeTrackId}`) ||
        (page === 'library' && openNoteId && key === `note:${openNoteId}`) ||
        (page !== 'track' && !(page === 'library' && openNoteId) && key === page)
      if (isActive && next.length > 0) {
        const fallback = next[Math.max(0, idx - 1)]
        window.setTimeout(() => activateTab(fallback), 0)
      }
      return next
    })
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
      setOpenNoteId(n.note_id)
      go('library')
    }
  }

  const handleRespondInviteFromNotif = async (
    inviteId: string,
    action: 'accepted' | 'declined',
    notifId: string,
    trackId?: string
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

  const createTrack = async (e: React.FormEvent) => {
    e.preventDefault()
    const tpl = trTemplates.find((x) => x.id === selectedTplId)
    const tr = await api.createTrack({
      team_id: teamId,
      title: trTitle,
      description: trDesc,
      kind: trKind,
      planning_unit: trUnit,
      due_date: trDue,
    })
    if (tpl && tpl.chapters.length > 0) {
      await api.importBlueprint(tr.id, tpl.chapters).catch(() => {})
    }
    setTrTitle('')
    setTrDesc('')
    setTrDue('')
    setSelectedTplId('')
    setShowNewTrack(false)
    await loadWorkspace(teamId)
    openTrack(tr.id)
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

  const NavBtn = ({ id, icon: Icon, label, count }: { id: Page; icon: React.ComponentType<{ size?: number }>; label: string; count?: number }) => (
    <button
      onClick={() => go(id)}
      className={`w-full h-9 lg:h-8 px-2.5 rounded-md flex items-center justify-between text-sm transition-colors ${
        page === id
          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60'
      }`}
    >
      <span className="flex items-center gap-2.5 truncate">
        <Icon size={16} />
        <span className="truncate">{label}</span>
      </span>
      {count ? <span className="text-xs text-[var(--text-tertiary)]">{count}</span> : null}
    </button>
  )

  const filteredVaultNotes = treeFilter.trim()
    ? vaultNotes.filter((n) => n.title.toLowerCase().includes(treeFilter.trim().toLowerCase()))
    : vaultNotes

  const folderNames = Array.from(
    new Set(
      filteredVaultNotes
        .filter((n) => !n.folder_id && n.collection)
        .map((n) => n.collection)
    )
  )

  const currentProjectId = activeTrackId || tracks[0]?.id || ''

  const sidebarContent = (
    <div className="flex flex-col h-full px-3 pb-3 select-none bg-[var(--bg-sidebar)] text-[var(--text-secondary)]">
      {/* Project Switcher Row (52px, matches Figma) */}
      <div className="h-[52px] flex items-center gap-2 px-1 shrink-0">
        <Layers size={18} className="text-[var(--accent)] shrink-0" />
        {tracks.length > 0 ? (
          <select
            value={currentProjectId}
            onChange={(e) => {
              const id = e.target.value
              if (id === '__new__') {
                setShowNewTrack(true)
                return
              }
              openTrack(id)
            }}
            className="flex-1 min-w-0 bg-transparent text-[14px] font-semibold text-[var(--text-primary)] tracking-[-0.01em] outline-none truncate cursor-pointer"
          >
            {tracks.map((tr) => (
              <option key={tr.id} value={tr.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                {tr.title}
              </option>
            ))}
            <option value="__new__" className="bg-[var(--bg-surface)] text-[var(--accent-text)]">
              {t('newProjectAction')}
            </option>
          </select>
        ) : (
          <button
            onClick={() => setShowNewTrack(true)}
            className="flex-1 min-w-0 text-left text-[14px] font-semibold text-[var(--text-primary)] truncate"
          >
            {activeTeamName}
          </button>
        )}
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

      {/* Search Trigger Field (matches Figma Поиск ⌘K) */}
      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        className="w-full h-[34px] px-2.5 mb-3 rounded-[7px] border border-[var(--border-default)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)] flex items-center gap-2 text-[13px] text-[var(--text-secondary)] transition-colors shrink-0"
      >
        <Search size={15} className="text-[var(--text-secondary)] shrink-0" />
        <span className="flex-1 text-left">{t('searchPlaceholder').replace('…', '')}</span>
        <span className="text-[12px] text-[var(--text-tertiary)]">⌘K</span>
      </button>

      {/* Primary Project Navigation */}
      <div className="space-y-0.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (currentProjectId) {
              openTrack(currentProjectId)
            } else {
              go('home')
            }
          }}
          className={`w-full h-[33px] px-2 rounded-[6px] flex items-center gap-2.5 text-[13px] transition-colors ${
            page === 'home'
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]'
          }`}
        >
          <Calendar size={15} className="shrink-0" />
          <span className="truncate">{t('today')}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (currentProjectId) {
              openTrack(currentProjectId)
            } else {
              go('tracks')
            }
          }}
          className={`w-full h-[33px] px-2 rounded-[6px] flex items-center gap-2.5 text-[13px] transition-colors ${
            page === 'track' || page === 'tracks'
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers size={15} className="shrink-0" />
          <span className="truncate">{t('projectPlan')}</span>
        </button>
      </div>

      <hr className="border-0 border-t border-[var(--border-default)] my-3.5 shrink-0" />

      {/* Scrollable Project Materials Tree */}
      <div className="flex-1 overflow-y-auto space-y-0.5 pr-0.5">
        <div className="flex items-center justify-between px-2 pb-1.5">
          <span className="text-[12px] font-semibold text-[var(--text-secondary)]">{t('projectMaterials')}</span>
          <div className="flex items-center gap-0.5">
            {currentProjectId && (
              <button
                type="button"
                onClick={() => {
                  setActiveTrackId(currentProjectId)
                  setNewFolderErr('')
                  setNewFolderConflictId(null)
                  setNewFolderOpen(true)
                }}
                title={t('newFolder')}
                className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Folder size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => go('library')}
              title={t('newNote')}
              className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        {/* Project-scoped folders (P0/P1) */}
        {projectFolders.map((pf) => {
          const pfNotes = filteredVaultNotes.filter((n) => n.folder_id === pf.id)
          const collapsed = !!collapsedFolders[pf.id]
          return (
            <div key={pf.id}>
              <button
                type="button"
                onClick={() => setCollapsedFolders((prev) => ({ ...prev, [pf.id]: !prev[pf.id] }))}
                className="w-full h-[33px] px-1.5 rounded-[6px] flex items-center gap-2 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] transition-colors"
              >
                {collapsed ? <ChevronRight size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
                <Folder size={15} className="shrink-0" />
                <span className="truncate flex-1 text-left">{pf.name}</span>
              </button>
              {!collapsed && pfNotes.length > 0 && (
                <div className="ml-4 pl-1.5 border-l border-[var(--border-default)] space-y-0.5 my-0.5">
                  {pfNotes.map((n) => {
                    const isActive = page === 'library' && openNoteId === n.id
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => openVaultNote(n.id, n.title)}
                        className={`w-full h-[33px] px-2 rounded-[6px] flex items-center gap-2 text-[13px] transition-colors ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <FileText size={14} className="shrink-0" />
                        <span className="truncate text-left">{n.title}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}

        {/* Existing collections/folders */}
        {folderNames.map((fname) => {
          const notesInFolder = filteredVaultNotes.filter((n) => !n.folder_id && (n.collection || 'General') === fname)
          if (notesInFolder.length === 0 && projectFolders.length > 0) return null
          const collapsed = !!collapsedFolders[fname]
          return (
            <div key={fname}>
              <button
                type="button"
                onClick={() => setCollapsedFolders((prev) => ({ ...prev, [fname]: !prev[fname] }))}
                className="w-full h-[33px] px-1.5 rounded-[6px] flex items-center gap-2 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] transition-colors"
              >
                {collapsed ? <ChevronRight size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
                <Folder size={15} className="shrink-0" />
                <span className="truncate flex-1 text-left">{fname}</span>
              </button>
              {!collapsed && notesInFolder.length > 0 && (
                <div className="ml-4 pl-1.5 border-l border-[var(--border-default)] space-y-0.5 my-0.5">
                  {notesInFolder.map((n) => {
                    const isActive = page === 'library' && openNoteId === n.id
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => openVaultNote(n.id, n.title)}
                        className={`w-full h-[33px] px-2 rounded-[6px] flex items-center gap-2 text-[13px] transition-colors ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <FileText size={14} className="shrink-0" />
                        <span className="truncate text-left">{n.title}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}

        <hr className="border-0 border-t border-[var(--border-default)] my-3.5" />

        {/* Team Knowledge Base & Personal Drafts (matches Figma) */}
        <button
          type="button"
          onClick={() => {
            setOpenNoteId(undefined)
            go('library')
          }}
          className={`w-full h-[33px] px-2 rounded-[6px] flex items-center gap-2.5 text-[13px] transition-colors ${
            page === 'library' && !openNoteId
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]'
          }`}
        >
          <BookOpen size={15} className="shrink-0" />
          <span className="truncate">{t('knowledgeBase')}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setOpenNoteId(undefined)
            go('library')
          }}
          className="w-full h-[33px] px-2 rounded-[6px] flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] transition-colors"
        >
          <FileText size={15} className="shrink-0" />
          <span className="truncate">{t('myDrafts')}</span>
        </button>

        {/* Mobile Drawer Extra Nav */}
        <div className="lg:hidden space-y-0.5 pt-2 border-t border-[var(--border-default)] mt-2">
          <NavBtn id="graph" icon={Share2} label={t('graph')} />
          <NavBtn id="invites" icon={Mail} label={t('invitations')} count={pendingInvites.length || undefined} />
          <NavBtn id="profile" icon={Gauge} label={t('planningProfile')} />
          <NavBtn id="settings" icon={Settings} label={t('settings')} />
        </div>
      </div>

      {/* Compact Team Switcher at Bottom (only if multiple teams) */}
      {teams.length > 1 && (
        <div className="pt-2 border-t border-[var(--border-default)] flex items-center gap-1.5">
          <select
            value={teamId}
            onChange={(e) => loadWorkspace(e.target.value)}
            className="flex-1 min-w-0 bg-transparent text-[12px] text-[var(--text-secondary)] outline-none truncate"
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
    </div>
  )

  return (
    <div className="h-[100dvh] flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Far-Left Activity Ribbon (49px, matches Figma) */}
      <aside className="hidden lg:flex w-[49px] shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-default)] flex-col items-center pt-2.5 pb-4 gap-2">
        <button
          onClick={() => setSidebarCollapsed((v) => !v)}
          title={sidebarCollapsed ? t('showSidebar') : t('collapseSidebar')}
          className="w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <PanelLeft size={18} />
        </button>
        {(
          [
            ['library', BookOpen, t('library')],
            ['graph', Share2, t('graph')],
            ['tracks', Layers, t('tracks')],
            ['profile', Gauge, t('planningProfile')],
            ['invites', Mail, t('invitations')],
          ] as [Page, React.ComponentType<{ size?: number }>, string][]
        ).map(([id, Icon, lbl]) => {
          const active = page === id || (id === 'tracks' && page === 'track')
          return (
            <button
              key={id}
              onClick={() => go(id)}
              title={lbl}
              className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Icon size={18} />
              {id === 'invites' && pendingInvites.length > 0 && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--danger)]" />
              )}
            </button>
          )
        })}

        <div className="flex-1" />

        <button
          onClick={() => setDark(!dark)}
          title={dark ? t('lightTheme') : t('darkTheme')}
          className="w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          onClick={() => go('settings')}
          title={t('settings')}
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            page === 'settings'
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Settings size={18} />
        </button>
        <button
          onClick={() => go('settings')}
          title={user.name}
          className="w-[29px] h-[29px] rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold text-[11px] flex items-center justify-center mt-0.5"
        >
          {user.name
            .split(/\s+/)
            .map((w) => w[0])
            .join('')
            .slice(0, 2)
            .toUpperCase()}
        </button>
      </aside>

      {/* Collapsible Project Sidebar (246px, matches Figma) */}
      {!sidebarCollapsed && (
        <aside className="hidden lg:block w-[246px] shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-default)]">
          {sidebarContent}
        </aside>
      )}

      {/* Tablet Icon Rail (md..lg, matches Figma T1/T2/T3) */}
      <aside className="hidden md:flex lg:hidden w-16 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-default)] flex-col items-center py-3 gap-2">
        <button
          onClick={() => setDrawerOpen(true)}
          title={activeTeamName}
          className="w-9 h-9 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center font-semibold text-sm mb-1"
        >
          {activeTeamName[0].toUpperCase()}
        </button>
        <div className="mb-1">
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
        {(
          [
            ['home', Home, t('home')],
            ['tracks', Layers, t('tracks')],
            ['invites', Mail, t('invitations')],
            ['library', BookOpen, t('library')],
            ['graph', Share2, t('graph')],
            ['profile', Gauge, t('planningProfile')],
          ] as [Page, React.ComponentType<{ size?: number }>, string][]
        ).map(([id, Icon, lbl]) => (
          <button
            key={id}
            onClick={() => go(id)}
            title={lbl}
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
              page === id
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Icon size={18} />
          </button>
        ))}
        <div className="flex-1" />
        <button onClick={() => setDark(!dark)} className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button onClick={() => go('settings')} title={t('settings')} className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          <Settings size={17} />
        </button>
        <button onClick={() => setDrawerOpen(true)} className="mt-1">
          <Avatar name={user.name} src={user.avatar_url} color={user.avatar_color} size={28} />
        </button>
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-black/45" onClick={() => setDrawerOpen(false)}>
          <div
            className="w-[276px] max-w-[85vw] h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-default)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Mobile Top Bar (< md) */}
        <header className="md:hidden h-12 px-4 border-b border-[var(--border-default)] flex items-center justify-between bg-[var(--bg-canvas)] shrink-0">
          <button
            onClick={() => setDrawerOpen(true)}
            className="p-1.5 -ml-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] flex items-center gap-2"
          >
            <PanelLeft size={18} />
            <span className="text-sm font-semibold text-[var(--text-primary)] truncate max-w-[160px]">{activeTeamName}</span>
          </button>
          <div className="flex items-center gap-2">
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
            <LangSwitcher onChange={onLocaleChange} />
            <button
              onClick={() => setShowNewTrack(true)}
              className="h-7 px-2.5 rounded-md bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <Plus size={14} />
            </button>
          </div>
        </header>

        {/* Obsidian Multi-Tab Workspace Bar (md+) */}
        <div className="hidden md:flex h-9 px-2 pt-1.5 gap-1 items-end bg-[var(--bg-app)] border-b border-[var(--border-default)] shrink-0 overflow-x-auto">
              {openTabs.map((tb) => {
            const active =
              (tb.trackId && page === 'track' && activeTrackId === tb.trackId) ||
              (tb.noteId && page === 'library' && openNoteId === tb.noteId) ||
              (!tb.trackId && !tb.noteId && page === tb.page && !(page === 'library' && openNoteId))
            const tabLabel = !tb.trackId && !tb.noteId ? pageTitle(tb.page) : tb.title
            return (
              <button
                key={tb.key}
                onClick={() => activateTab(tb)}
                className={`group h-[30px] max-w-[200px] px-3 rounded-t-lg flex items-center gap-2 text-[11.5px] transition-colors shrink-0 border border-b-0 ${
                  active
                    ? 'bg-[var(--bg-canvas)] border-[var(--border-default)] text-[var(--text-primary)] font-medium'
                    : 'bg-[var(--bg-sidebar)]/70 border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-sidebar)]'
                }`}
              >
                {tb.noteId ? (
                  <FileText size={12} className="text-[var(--accent-text)] shrink-0" />
                ) : tb.trackId ? (
                  <Layers size={12} className="text-[var(--success)] shrink-0" />
                ) : tb.page === 'graph' ? (
                  <Share2 size={12} className="text-[var(--wikilink)] shrink-0" />
                ) : tb.page === 'profile' ? (
                  <Gauge size={12} className="text-[var(--accent-text)] shrink-0" />
                ) : (
                  <Home size={12} className="text-[var(--text-tertiary)] shrink-0" />
                )}
                <span className="truncate">{tabLabel}</span>
                {openTabs.length > 1 && (
                  <span
                    onClick={(e) => closeTab(tb.key, e)}
                    className="ml-0.5 p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] opacity-60 group-hover:opacity-100"
                  >
                    <X size={11} />
                  </span>
                )}
              </button>
            )
          })}
          <button
            onClick={() => setSearchOpen(true)}
            title={t('newTabQuickSwitcher')}
            className="h-[28px] w-7 mb-0.5 rounded-md flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0"
          >
            <Plus size={13} />
          </button>
          <div className="flex-1" />
          <div className="pb-1 pr-1 flex items-center gap-2 shrink-0">
            <LangSwitcher onChange={onLocaleChange} />
            <button
              onClick={() => setSearchOpen(true)}
              className="h-6 px-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] hover:border-[var(--border-strong)] text-[11px] text-[var(--text-tertiary)] inline-flex items-center gap-1.5"
            >
              <Search size={11} />
              <span className="hidden xl:inline">{t('searchPlaceholder').replace('…', '')}</span>
              <Kbd className="!py-0 !px-1 !text-[9.5px]">⌘K</Kbd>
            </button>
          </div>
        </div>

        {/* Active Page */}
        <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {page === 'home' && (
            <div className="flex flex-col h-full">
              <div className="hidden md:flex h-[52px] px-6 border-b border-[var(--border-default)] items-center justify-between shrink-0">
                <span className="text-sm font-medium">{t('home')}</span>
                <button
                  onClick={() => setShowNewTrack(true)}
                  className="h-8 px-3.5 rounded-lg ui-btn-primary text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> {t('newTrack')}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 space-y-6">
                <div className="rounded-2xl border border-[var(--border-default)] bg-gradient-to-br from-[var(--accent-soft)] via-[var(--bg-surface)] to-[var(--bg-surface)] p-5 md:p-6 flex flex-wrap items-center justify-between gap-4 shadow-2xs">
                  <div>
                    <h1 className="text-xl md:text-2xl font-bold tracking-tight">
                      {t('goodMorning')}, {user.name.split(' ')[0]}
                    </h1>
                    <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
                      {tracks.length} {t('tracks')} · {pendingInvites.length} {t('invitations')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <a
                      href="https://github.com/Ferchke7/ShareItUp-Native/releases"
                      target="_blank"
                      rel="noreferrer"
                      className="h-9 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Terminal size={13} className="text-[var(--accent-text)]" /> {t('nativeAppsBtn')}
                    </a>
                    <button
                      onClick={() => setShowNewTrack(true)}
                      className="h-9 px-4 rounded-xl ui-btn-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus size={14} /> {t('newTrack')}
                    </button>
                  </div>
                </div>

                {pendingInvites.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)] flex items-center justify-between gap-3">
                    <div className="text-xs md:text-sm font-medium truncate">
                      {pendingInvites[0].inviter_name} → “{pendingInvites[0].track_title}”
                    </div>
                    <button onClick={() => go('invites')} className="h-7 px-3 rounded-md bg-[var(--accent)] text-white text-xs font-medium shrink-0">
                      {t('invitations')} ({pendingInvites.length})
                    </button>
                  </div>
                )}

                <div className="grid xl:grid-cols-[1fr_360px] gap-5 items-start">
                  <div className="space-y-3">
                    <h2 className="text-sm md:text-base font-semibold">{t('activeTracks')}</h2>
                    {tracks.length === 0 ? (
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
                        <p className="text-sm text-[var(--text-secondary)]">{t('noTracksYet')}</p>
                        <button onClick={() => setShowNewTrack(true)} className="h-9 px-4 rounded-md bg-[var(--accent)] text-white text-sm font-medium">
                          {t('newTrack')}
                        </button>
                      </div>
                    ) : (
                      <div className="grid sm:grid-cols-2 xl:grid-cols-1 gap-3">
                        {tracks.map((tr) => (
                          <div
                            key={tr.id}
                            onClick={() => openTrack(tr.id)}
                            className="ui-card-interactive p-4 cursor-pointer space-y-3"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                                  <span className="truncate">{tr.title}</span>
                                  <Badge tone={tr.kind === 'tasks' ? 'purple' : tr.kind === 'individual' ? 'success' : 'accent'}>
                                    {t(tr.kind)}
                                  </Badge>
                                </div>
                                <div className="text-xs text-[var(--text-tertiary)] mt-0.5">
                                  {tr.item_count} {t('items').toLowerCase()} · {tr.participant_count} {t('participants').toLowerCase()}
                                  {tr.due_date ? ` · ${tr.due_date}` : ''}
                                </div>
                              </div>
                              <ProgressRing percent={tr.my_progress} />
                            </div>
                            <ProgressBar percent={tr.my_progress} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
                    <h3 className="text-sm font-semibold">{t('recentChanges')}</h3>
                    {activity.length === 0 ? (
                      <p className="text-xs text-[var(--text-tertiary)]">{t('noChangesYet')}</p>
                    ) : (
                      activity.slice(0, 8).map((a) => (
                        <div key={a.id} className="flex items-start gap-2.5 text-xs">
                          <Avatar name={a.user_name} size={24} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold">{a.user_name}</span>
                              <Badge tone={a.to_percent === 100 ? 'success' : 'accent'}>
                                {a.from_percent}% → {a.to_percent}%
                              </Badge>
                            </div>
                            <div className="text-[var(--text-secondary)] truncate">{a.item_title}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {page === 'tracks' && (
            <div className="flex flex-col h-full">
              <div className="h-12 md:h-[52px] px-4 md:px-6 border-b border-[var(--border-default)] flex items-center justify-between shrink-0">
                <span className="text-sm font-medium">{t('tracks')}</span>
                <button onClick={() => setShowNewTrack(true)} className="h-8 px-3 rounded-md bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center gap-1.5">
                  <Plus size={14} /> {t('newTrack')}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 grid sm:grid-cols-2 lg:grid-cols-3 gap-4 content-start">
                {tracks.map((tr) => (
                  <div
                    key={tr.id}
                    onClick={() => openTrack(tr.id)}
                    className="ui-card-interactive p-4 md:p-5 cursor-pointer space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={tr.kind === 'tasks' ? 'purple' : tr.kind === 'individual' ? 'success' : 'accent'}>{t(tr.kind)}</Badge>
                      <span className="text-xs text-[var(--text-tertiary)]">{tr.due_date || t('noDeadline')}</span>
                    </div>
                    <div className="font-semibold">{tr.title}</div>
                    {tr.description && <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{tr.description}</p>}
                    <ProgressBar percent={tr.my_progress} />
                    <div className="flex justify-between text-xs text-[var(--text-tertiary)]">
                      <span>{tr.item_count} {t('items').toLowerCase()}</span>
                      <span className="font-semibold text-[var(--text-primary)]">{tr.my_progress}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {page === 'track' && activeTrackId && (
            <TrackDetailPage
              trackId={activeTrackId}
              teamId={teamId}
              currentUserId={user.id}
              userName={user.name}
              initialItemId={activeItemId}
              initialNoteId={activeTrackNoteId}
              refreshSignal={trackRefreshTick}
              onBack={() => go('tracks')}
            />
          )}

          {page === 'invites' && (
            <div className="flex flex-col h-full">
              <div className="hidden md:flex h-[52px] px-6 border-b border-[var(--border-default)] items-center shrink-0">
                <span className="text-sm font-medium">{t('invitations')}</span>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-3xl space-y-4">
                <h1 className="text-xl md:text-2xl font-semibold">{t('pendingInvites')}</h1>
                {pendingInvites.length === 0 ? (
                  <p className="text-sm text-[var(--text-tertiary)]">{t('noInvites')}</p>
                ) : (
                  pendingInvites.map((inv) => (
                    <div key={inv.id} className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-base">{inv.track_title}</div>
                          <div className="text-xs text-[var(--text-secondary)]">{t('invitedBy')} {inv.inviter_name}</div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={async () => {
                              await api.respondInvite(inv.id, 'declined')
                              await loadWorkspace(teamId)
                            }}
                            className="flex-1 sm:flex-none h-8 px-3 rounded-md border border-[var(--border-strong)] text-xs font-medium inline-flex items-center justify-center gap-1"
                          >
                            <X size={14} /> {t('decline')}
                          </button>
                          <button
                            onClick={async () => {
                              await api.respondInvite(inv.id, 'accepted')
                              await loadWorkspace(teamId)
                              openTrack(inv.track_id)
                            }}
                            className="flex-1 sm:flex-none h-8 px-3 rounded-md bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center justify-center gap-1"
                          >
                            <Check size={14} /> {t('accept')}
                          </button>
                        </div>
                      </div>
                      {inv.message && <p className="text-sm text-[var(--text-secondary)] p-3 rounded-lg bg-[var(--bg-subtle)]">{inv.message}</p>}
                    </div>
                  ))
                )}
              </div>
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
          {page === 'graph' && <GraphPage teamId={teamId} onOpenNote={(id, title) => openVaultNote(id, title)} />}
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

        {/* Mobile Bottom Tab Bar (< md, matches Figma M1-M5) */}
        <nav className="md:hidden h-16 px-1 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] grid grid-cols-5 items-center shrink-0">
          {(
            [
              ['home', Home, t('home')],
              ['tracks', Layers, t('tracks')],
              ['library', BookOpen, t('notes')],
              ['profile', Gauge, t('schedule')],
              ['settings', Settings, t('settings')],
            ] as [Page, React.ComponentType<{ size?: number }>, string][]
          ).map(([id, Icon, lbl]) => {
            const active = page === id || (id === 'tracks' && page === 'track')
            return (
              <button
                key={id}
                onClick={() => go(id)}
                className={`flex flex-col items-center justify-center gap-1 py-1 text-[10px] font-medium ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
                }`}
              >
                <Icon size={18} />
                <span className="truncate max-w-[68px]">{lbl}</span>
              </button>
            )
          })}
        </nav>
      </div>

      {/* Modal: Borderless Obsidian New Track Composer */}
      {showNewTrack && (
        <Modal
          size="lg"
          noBodyPadding
          eyebrow={
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <Layers size={13} className="text-[var(--accent-text)]" />
              <span>{t('createTrackTitle')}</span>
            </span>
          }
          onClose={() => setShowNewTrack(false)}
        >
          <form onSubmit={createTrack} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* 1-Click Book / Goal Blueprint Picker */}
              {trTemplates.length > 0 && (
                <div className="space-y-2">
                  <div className="ui-section-label">{t('orStartFromTemplate')}</div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTplId('')
                        setTrTitle('')
                        setTrDesc('')
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-all ${
                        !selectedTplId
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                          : 'bg-[var(--bg-sidebar)] border-[var(--border-default)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {t('blankCustomPlan')}
                    </button>
                    {trTemplates.map((tpl) => {
                      const active = selectedTplId === tpl.id
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setSelectedTplId(tpl.id)
                            setTrTitle(tpl.title)
                            setTrDesc(tpl.description)
                            setTrUnit((tpl.planning_unit as 'hours' | 'pages' | 'lectures' | 'problems') || 'pages')
                            const d = new Date()
                            d.setDate(d.getDate() + (tpl.suggested_days || 21))
                            setTrDue(d.toISOString().slice(0, 10))
                          }}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-all inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-sidebar)] border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <BookOpen size={12} />
                          <span>{tpl.title.length > 28 ? `${tpl.title.slice(0, 27)}…` : tpl.title}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <input
                required
                autoFocus
                value={trTitle}
                onChange={(e) => setTrTitle(e.target.value)}
                placeholder={t('trackTitlePlaceholder')}
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />
              <textarea
                rows={2}
                value={trDesc}
                onChange={(e) => setTrDesc(e.target.value)}
                placeholder={t('trackDescPlaceholder')}
                className="w-full p-2.5 text-sm"
              />

              {/* Segmented Track Type Selector */}
              <div className="space-y-1.5">
                <div className="ui-section-label">{t('trackType')}</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['together', t('together'), t('trackSubShared')],
                      ['individual', t('individual'), t('trackSubPersonal')],
                      ['tasks', t('tasks'), t('trackSubTasks')],
                    ] as const
                  ).map(([val, lbl, sub]) => {
                    const active = trKind === val
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setTrKind(val)}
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">{t('planningUnit')}</label>
                  <select value={trUnit} onChange={(e) => setTrUnit(e.target.value as 'hours' | 'pages' | 'lectures' | 'problems')} className="w-full h-9 px-2.5 text-xs">
                    <option value="pages">{t('unitPages')}</option>
                    <option value="lectures">{t('unitLectures')}</option>
                    <option value="problems">{t('unitProblems')}</option>
                    <option value="hours">{t('unitHours')}</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1">{t('dueDate')}</label>
                  <input type="date" value={trDue} onChange={(e) => setTrDue(e.target.value)} className="w-full h-9 px-2.5 text-xs" />
                </div>
              </div>
            </div>

            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewTrack(false)}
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

      {/* Modal: New Project Folder (410px, matches newfolder.png) */}
      {newFolderOpen && (
        <Modal
          title={t('newFolder')}
          onClose={() => setNewFolderOpen(false)}
          size="md"
        >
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
                const created = await api.createFolder({ team_id: teamId, track_id: activeTrackId, name: trimmed })
                setProjectFolders((prev) => [...prev, created])
                setNewFolderName('')
                setNewFolderOpen(false)
              } catch (err: any) {
                const msg = err?.message || t('failedCreateFolder')
                setNewFolderErr(msg)
                const match = projectFolders.find((f) => f.normalized_name === trimmed.toLowerCase())
                if (match) setNewFolderConflictId(match.id)
              }
            }}
            className="space-y-3"
          >
            <div className="text-[13px] text-[var(--text-secondary)]">
              {tracks.find((tr) => tr.id === activeTrackId)?.title || activeTeamName}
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

      {/* Modal: ⌘K Search (matches Figma screens 11-13) */}
      {searchOpen && (() => {
        const filteredTracks = tracks.filter((tr) => tr.title.toLowerCase().includes(searchQ.toLowerCase()))
        const showTracks = searchScope === 'all' || searchScope === 'tracks'
        const showNotes = searchScope === 'all' || searchScope === 'notes'
        const previewNote = searchNotes[0] || null
        return (
          <div className="fixed inset-0 z-50 flex items-start justify-center ui-overlay pt-[9vh] p-4" onClick={() => setSearchOpen(false)}>
            <div
              className="w-full max-w-[780px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)] shadow-[var(--shadow-modal)] overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Search Bar */}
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

              {/* Scope & Type Tabs */}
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

              {/* Two-Column Body: Results + Live Preview */}
              <div className="grid md:grid-cols-[1.2fr_1fr] min-h-[300px] max-h-[420px]">
                <div role="listbox" aria-label={t('searchPlaceholder')} className="overflow-y-auto p-4 space-y-2 border-r border-[var(--border-default)]">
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
                                openVaultNote(n.id, n.title)
                              }}
                              className={`w-full px-3 py-2.5 rounded-xl text-left transition-colors ${
                                idx === 0
                                  ? 'bg-[var(--accent-soft)]'
                                  : 'hover:bg-[var(--bg-sidebar)]'
                              }`}
                            >
                              <div className={`text-[14px] font-semibold truncate ${idx === 0 ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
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
                            <div className="text-[12px] text-[var(--text-tertiary)]">{t('projectLabel')} · {tr.my_progress}%</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Preview Pane (matches Figma screen 12) */}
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
                          openVaultNote(previewNote.id, previewNote.title)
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

              {/* Footer */}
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

      {/* Modal: Borderless New Team */}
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
