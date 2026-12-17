import React, { useEffect, useRef, useState } from 'react'
import {
  Home,
  Layers,
  Mail,
  BookOpen,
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
import { api, AppNotification, Note, NoteCategory, ProgressChange, Team, Track, TrackInvite, User } from './lib/api'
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
          setSearchError(err instanceof Error ? err.message : 'Ошибка поиска')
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

  // New track form
  const [trTitle, setTrTitle] = useState('')
  const [trDesc, setTrDesc] = useState('')
  const [trKind, setTrKind] = useState<'together' | 'individual' | 'tasks'>('together')
  const [trUnit, setTrUnit] = useState<'hours' | 'pages' | 'lectures' | 'problems'>('pages')
  const [trDue, setTrDue] = useState('')
  const [teamName, setTeamName] = useState('')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('shareitup_theme', dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setUser(u)
        if (u.locale) setLocale(u.locale)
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
    setOpenTabs([{ key: 'home', page: 'home', title: 'Home' }])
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
    const tr = await api.createTrack({
      team_id: teamId,
      title: trTitle,
      description: trDesc,
      kind: trKind,
      planning_unit: trUnit,
      due_date: trDue,
    })
    setTrTitle('')
    setTrDesc('')
    setTrDue('')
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
    new Set([
      ...vaultCategories.map((c) => c.name),
      ...filteredVaultNotes.map((n) => n.collection || 'General'),
    ])
  )

  const sidebarContent = (
    <div className="flex flex-col h-full p-2.5 gap-1.5 select-none">
      {/* Vault switcher + Live Notification Bell */}
      <div className="flex items-center gap-1.5 px-1.5 py-1">
        <div className="w-6 h-6 rounded-md bg-[var(--accent)] text-white flex items-center justify-center font-semibold text-[11px] shrink-0">
          {activeTeamName[0].toUpperCase()}
        </div>
        <select
          value={teamId}
          onChange={(e) => loadWorkspace(e.target.value)}
          className="flex-1 min-w-0 bg-transparent text-xs font-semibold tracking-tight outline-none truncate"
        >
          {teams.map((tm) => (
            <option key={tm.id} value={tm.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
              {tm.name}
            </option>
          ))}
        </select>
        <button onClick={() => setShowNewTeam(true)} title={t('createTeam')} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] shrink-0">
          <Plus size={13} />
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

      {/* Vault File Filter */}
      <div className="flex items-center gap-1.5 px-2 h-7 rounded-md border border-[var(--border-default)] bg-[var(--bg-app)]">
        <Search size={12} className="text-[var(--text-tertiary)] shrink-0" />
        <input
          value={treeFilter}
          onChange={(e) => setTreeFilter(e.target.value)}
          placeholder="Filter vault files…"
          className="flex-1 min-w-0 bg-transparent text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
        />
        {treeFilter ? (
          <button onClick={() => setTreeFilter('')} className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
            ×
          </button>
        ) : (
          <button onClick={() => setSearchOpen(true)} title="Quick Switcher">
            <Kbd className="!py-0.5 !px-1 !text-[9.5px]">⌘K</Kbd>
          </button>
        )}
      </div>

      {/* Scrollable Obsidian Vault File Tree + Active Tracks */}
      <div className="flex-1 overflow-y-auto space-y-3 pr-0.5 pt-1">
        {/* Vault Folders & Notes Tree */}
        <div className="space-y-0.5">
          <div className="flex items-center justify-between px-2 py-0.5">
            <button onClick={() => go('library')} className="ui-section-label hover:text-[var(--text-primary)] transition-colors">
              Материалы ({vaultNotes.length})
            </button>
            <div className="flex items-center gap-1">
              {activeTrackId && (
                <button
                  onClick={() => {
                    setNewFolderErr('')
                    setNewFolderConflictId(null)
                    setNewFolderOpen(true)
                  }}
                  title="Новая папка"
                  className="p-0.5 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Folder size={12} />
                </button>
              )}
              <button onClick={() => go('library')} title={t('newNote')} className="p-0.5 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
                <Plus size={12} />
              </button>
            </div>
          </div>
          {projectFolders.length > 0 && (
            <div className="space-y-0.5 pb-1">
              {projectFolders.map((pf) => {
                const pfNotes = filteredVaultNotes.filter((n) => n.folder_id === pf.id)
                const collapsed = !!collapsedFolders[pf.id] && !treeFilter.trim()
                return (
                  <div key={pf.id}>
                    <button
                      onClick={() => setCollapsedFolders((prev) => ({ ...prev, [pf.id]: !prev[pf.id] }))}
                      className="w-full h-7 px-1.5 rounded-md flex items-center justify-between gap-1.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)] transition-colors"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {collapsed ? <ChevronRight size={12} className="text-[var(--text-tertiary)] shrink-0" /> : <ChevronDown size={12} className="text-[var(--text-tertiary)] shrink-0" />}
                        <Folder size={13} className="text-[var(--accent-text)] shrink-0" />
                        <span className="truncate font-medium">{pf.name}</span>
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-tertiary)]">{pfNotes.length}</span>
                    </button>
                    {!collapsed && pfNotes.length > 0 && (
                      <div className="ml-3 pl-2 border-l border-[var(--border-default)]/80 space-y-0.5 mt-0.5">
                        {pfNotes.map((n) => {
                          const isActive = page === 'library' && openNoteId === n.id
                          return (
                            <button
                              key={n.id}
                              onClick={() => openVaultNote(n.id, n.title)}
                              className={`w-full h-7 px-2 rounded-md flex items-center gap-1.5 text-[11.5px] transition-colors ${
                                isActive
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <FileText size={11} className="text-[var(--text-tertiary)] shrink-0" />
                              <span className="truncate text-left">{n.title}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {folderNames.length === 0 ? (
            <button
              onClick={() => go('library')}
              className="w-full px-2.5 py-1.5 rounded-md text-[11.5px] text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)]/60 text-left"
            >
              + Create first vault note…
            </button>
          ) : (
            folderNames.map((fname) => {
              const notesInFolder = filteredVaultNotes.filter((n) => (n.collection || 'General') === fname)
              if (treeFilter.trim() && notesInFolder.length === 0) return null
              const collapsed = !!collapsedFolders[fname] && !treeFilter.trim()
              const catMeta = vaultCategories.find((c) => c.name === fname)
              return (
                <div key={fname}>
                  <button
                    onClick={() => setCollapsedFolders((prev) => ({ ...prev, [fname]: !prev[fname] }))}
                    className="w-full h-7 px-1.5 rounded-md flex items-center justify-between gap-1.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {collapsed ? <ChevronRight size={12} className="text-[var(--text-tertiary)] shrink-0" /> : <ChevronDown size={12} className="text-[var(--text-tertiary)] shrink-0" />}
                      <Folder size={13} style={{ color: catMeta?.color || 'var(--accent-text)' }} className="shrink-0" />
                      <span className="truncate font-medium">{fname}</span>
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-tertiary)]">{notesInFolder.length}</span>
                  </button>
                  {!collapsed && notesInFolder.length > 0 && (
                    <div className="ml-3 pl-2 border-l border-[var(--border-default)]/80 space-y-0.5 mt-0.5">
                      {notesInFolder.map((n) => {
                        const isActive = page === 'library' && openNoteId === n.id
                        const hasCode = n.markdown?.includes('```')
                        return (
                          <button
                            key={n.id}
                            onClick={() => openVaultNote(n.id, n.title)}
                            className={`w-full h-7 px-2 rounded-md flex items-center gap-1.5 text-[11.5px] transition-colors ${
                              isActive
                                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium ring-1 ring-[var(--accent)]/40'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {hasCode ? <Terminal size={11} className="text-[var(--accent-text)] shrink-0" /> : <FileText size={11} className="text-[var(--text-tertiary)] shrink-0" />}
                            <span className="truncate text-left">{n.title}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>

        {/* Active Tracks & APS */}
        <div className="space-y-0.5 pt-1 border-t border-[var(--border-default)]/70">
          <div className="flex items-center justify-between px-2 py-0.5">
            <button onClick={() => go('tracks')} className="ui-section-label hover:text-[var(--text-primary)]">
              {t('myTracks')} ({tracks.length})
            </button>
            <button onClick={() => { setShowNewTrack(true); setDrawerOpen(false) }} title={t('newTrack')} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
              <Plus size={12} />
            </button>
          </div>
          {tracks.map((tr) => (
            <button
              key={tr.id}
              onClick={() => openTrack(tr.id)}
              className={`w-full h-7 px-2 rounded-md flex items-center gap-2 text-[11.5px] transition-colors ${
                page === 'track' && activeTrackId === tr.id
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium ring-1 ring-[var(--accent)]/40'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  background:
                    tr.kind === 'tasks' ? 'var(--purple)' : tr.kind === 'individual' ? 'var(--success)' : 'var(--accent)',
                }}
              />
              <span className="truncate flex-1 text-left">{tr.title}</span>
              <span className="text-[10.5px] font-mono text-[var(--success)]">{tr.my_progress}%</span>
            </button>
          ))}
        </div>

        {/* Quick Nav for Mobile/Drawer */}
        <div className="lg:hidden space-y-0.5 pt-2 border-t border-[var(--border-default)]">
          <NavBtn id="home" icon={Home} label={t('home')} />
          <NavBtn id="graph" icon={Share2} label={t('graph')} />
          <NavBtn id="invites" icon={Mail} label={t('invitations')} count={pendingInvites.length || undefined} />
          <NavBtn id="profile" icon={Gauge} label={t('planningProfile')} />
          <NavBtn id="settings" icon={Settings} label={t('settings')} />
        </div>
      </div>

      {/* Bottom Vault User Footer */}
      <div className="flex items-center justify-between pt-2 px-1 border-t border-[var(--border-default)]">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={user.name} src={user.avatar_url} color={user.avatar_color} size={24} />
          <div className="min-w-0">
            <div className="text-[11.5px] font-medium truncate">{user.name}</div>
            <div className="text-[10px] text-[var(--text-tertiary)] truncate">@{user.username || user.email}</div>
          </div>
        </div>
        <button
          onClick={async () => {
            await api.logout()
            resetWorkspace()
            setUser(null)
          }}
          title={t('signOut')}
          className="p-1.5 rounded text-[var(--text-tertiary)] hover:text-[var(--danger)]"
        >
          <LogOut size={13} />
        </button>
      </div>
    </div>
  )

  return (
    <div className="h-[100dvh] flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Far-Left Obsidian Activity Ribbon (lg+) */}
      <aside className="hidden lg:flex w-[44px] shrink-0 bg-[var(--bg-app)] border-r border-[var(--border-default)] flex-col items-center py-2.5 gap-1.5">
        <button
          onClick={() => setSidebarCollapsed((v) => !v)}
          title={sidebarCollapsed ? 'Show Vault Explorer' : 'Collapse Vault Explorer'}
          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
            !sidebarCollapsed ? 'text-[var(--text-primary)] bg-[var(--bg-subtle)]/70' : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <PanelLeft size={15} />
        </button>
        <div className="w-5 h-px bg-[var(--border-default)] my-0.5" />
        {(
          [
            ['library', BookOpen, t('library')],
            ['graph', Share2, t('graph')],
            ['home', Home, t('home')],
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
              className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent)]/50'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Icon size={16} />
              {id === 'invites' && pendingInvites.length > 0 && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--danger)]" />
              )}
            </button>
          )
        })}
        <button
          onClick={() => setSearchOpen(true)}
          title="Quick Switcher (⌘K)"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover)]"
        >
          <Search size={15} />
        </button>

        <div className="flex-1" />

        <button
          onClick={() => setDark(!dark)}
          title={dark ? 'Switch to Paper Light' : 'Switch to Obsidian Dark'}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          {dark ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <button
          onClick={() => go('settings')}
          title={t('settings')}
          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
            page === 'settings'
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
              : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Settings size={15} />
        </button>
      </aside>

      {/* Collapsible Vault File Explorer (lg+) */}
      {!sidebarCollapsed && (
        <aside className="hidden lg:block w-[248px] shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-default)]">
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
                <span className="truncate">{tb.title}</span>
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
            title="New tab / Quick Switcher (⌘K)"
            className="h-[28px] w-7 mb-0.5 rounded-md flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0"
          >
            <Plus size={13} />
          </button>
          <div className="flex-1" />
          <div className="pb-1 pr-1 flex items-center gap-2 shrink-0">
            <button
              onClick={() => setSearchOpen(true)}
              className="h-6 px-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] hover:border-[var(--border-strong)] text-[11px] text-[var(--text-tertiary)] inline-flex items-center gap-1.5"
            >
              <Search size={11} />
              <span className="hidden xl:inline">Quick Switcher</span>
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
                  className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> {t('newTrack')}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 space-y-5">
                <div>
                  <h1 className="text-xl md:text-2xl font-semibold">
                    {t('goodMorning')}, {user.name.split(' ')[0]}
                  </h1>
                  <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
                    {tracks.length} {t('tracks').toLowerCase()} · {pendingInvites.length} {t('invitations').toLowerCase()}
                  </p>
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
                            className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 hover:border-[var(--accent)] cursor-pointer transition-colors space-y-3"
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
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:p-5 hover:border-[var(--accent)] cursor-pointer space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={tr.kind === 'tasks' ? 'purple' : tr.kind === 'individual' ? 'success' : 'accent'}>{t(tr.kind)}</Badge>
                      <span className="text-xs text-[var(--text-tertiary)]">{tr.due_date || 'No deadline'}</span>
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
                          <div className="text-xs text-[var(--text-secondary)]">Invited by {inv.inviter_name}</div>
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
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              <input
                required
                autoFocus
                value={trTitle}
                onChange={(e) => setTrTitle(e.target.value)}
                placeholder="Go Concurrency Deep Dive…"
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />
              <textarea
                rows={2}
                value={trDesc}
                onChange={(e) => setTrDesc(e.target.value)}
                placeholder="Goal, chapters, or shared team milestones…"
                className="w-full p-2.5 text-sm"
              />

              {/* Segmented Track Type Selector */}
              <div className="space-y-1.5">
                <div className="ui-section-label">{t('trackType')}</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['together', t('together'), 'Shared 0–100%'],
                      ['individual', t('individual'), 'Personal pace'],
                      ['tasks', t('tasks'), 'Assign & claim'],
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
          title="Новая папка"
          onClose={() => setNewFolderOpen(false)}
          size="md"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const trimmed = newFolderName.trim()
              if (!trimmed) {
                setNewFolderErr('Введите название папки')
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
                const msg = err?.message || 'Не удалось создать папку'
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
              placeholder="Название папки"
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
                    Открыть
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
                Отмена
              </button>
              <button
                type="submit"
                className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium"
              >
                Создать
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Obsidian ⌘K Quick Switcher & Command Palette */}
      {searchOpen && (() => {
        const filteredTracks = tracks.filter((tr) => tr.title.toLowerCase().includes(searchQ.toLowerCase()))
        const showTracks = searchScope === 'all' || searchScope === 'tracks'
        const showNotes = searchScope === 'all' || searchScope === 'notes'
        return (
          <div className="fixed inset-0 z-50 flex items-start justify-center ui-overlay pt-[10vh] p-4" onClick={() => setSearchOpen(false)}>
            <div
              className="w-full max-w-[600px] rounded-2xl ui-modal overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Search Bar */}
              <div className="px-4 sm:px-5 h-13 flex items-center gap-3">
                <Search size={16} className="text-[var(--accent-text)] shrink-0" />
                <input
                  autoFocus
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder={`${t('quickSearch')} · notes, tracks, commands…`}
                  className="flex-1 bg-transparent !border-0 !shadow-none !p-0 text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
                />
                <Kbd>ESC</Kbd>
              </div>

              {/* Scope Filter Pills */}
              <div className="px-4 sm:px-5 pb-3 border-b border-[var(--border-default)] flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    ['all', `All · ${filteredTracks.length + searchNotes.length}`],
                    ['notes', `${t('notes')} · ${searchNotes.length}`],
                    ['tracks', `${t('tracks')} · ${filteredTracks.length}`],
                  ] as const
                ).map(([sc, lbl]) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setSearchScope(sc)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                      searchScope === sc
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent)]/50'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Results List */}
              <div role="listbox" aria-label="Результаты поиска" className="max-h-[380px] overflow-y-auto p-2 space-y-2">
                {searchError && (
                  <div className="px-3 py-2.5 rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] text-xs flex items-center justify-between gap-2">
                    <span>{searchError}</span>
                    <button
                      type="button"
                      onClick={() => setSearchQ((q) => q + '')}
                      className="px-2 py-1 rounded-md bg-[var(--bg-canvas)] text-[var(--text-primary)] font-medium"
                    >
                      Повторить
                    </button>
                  </div>
                )}
                {searchLoading && (
                  <div className="px-3 py-2 text-xs text-[var(--text-tertiary)]">Поиск…</div>
                )}
                {showNotes && (
                  <div>
                    <div className="px-2.5 py-1 ui-section-label">
                      {searchQ.trim() ? `${t('notes')} (${searchNotes.length})` : 'Недавние заметки'}
                    </div>
                    {searchNotes.length === 0 && !searchLoading ? (
                      <div className="px-3 py-3 text-xs text-[var(--text-tertiary)]">Ничего не найдено</div>
                    ) : (
                      <div className="space-y-0.5">
                        {searchNotes.map((n, idx) => (
                          <button
                            key={n.id}
                            role="option"
                            aria-selected={idx === 0 && !!searchQ}
                            onClick={() => {
                              setSearchOpen(false)
                              setOpenNoteId(n.id)
                              go('library')
                            }}
                            className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left text-[13px] transition-colors group ${
                              idx === 0 && searchQ
                                ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40'
                                : 'hover:bg-[var(--accent-soft)]/70'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <FileText size={14} className="text-[var(--accent-text)] shrink-0" />
                              <span className="font-medium text-[var(--text-primary)] truncate">{n.title}</span>
                              <span className="text-[11px] text-[var(--text-tertiary)] truncate hidden sm:inline">
                                {n.item_title || n.collection}
                              </span>
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-text)] shrink-0">
                              ↵ Open
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {showTracks && filteredTracks.length > 0 && (
                  <div>
                    <div className="px-2.5 py-1 ui-section-label">{t('tracks')}</div>
                    <div className="space-y-0.5">
                      {filteredTracks.map((tr) => (
                        <button
                          key={tr.id}
                          onClick={() => { setSearchOpen(false); openTrack(tr.id) }}
                          className="w-full px-3 py-2 rounded-xl hover:bg-[var(--accent-soft)]/70 flex items-center justify-between gap-3 text-left text-[13px] transition-colors group"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Layers size={14} className="text-[var(--success)] shrink-0" />
                            <span className="font-medium text-[var(--text-primary)] truncate">{tr.title}</span>
                            <span className="text-[11px] font-mono text-[var(--text-tertiary)]">{tr.my_progress}%</span>
                          </span>
                          <span className="font-mono text-[10.5px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-text)] shrink-0">
                            ↵ Jump
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Actions */}
                <div>
                  <div className="px-2.5 py-1 ui-section-label">Quick Actions</div>
                  <div className="space-y-0.5">
                    <button
                      onClick={() => {
                        setSearchOpen(false)
                        setShowNewTrack(true)
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[var(--accent-soft)]/70 flex items-center justify-between text-left text-[13px] transition-colors group"
                    >
                      <span className="flex items-center gap-2.5">
                        <Sparkles size={14} className="text-[var(--accent-text)]" />
                        <span className="font-medium text-[var(--text-primary)]">{t('newTrack')}</span>
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-text)]">Action</span>
                    </button>
                    <button
                      onClick={() => {
                        setSearchOpen(false)
                        go('graph')
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[var(--accent-soft)]/70 flex items-center justify-between text-left text-[13px] transition-colors group"
                    >
                      <span className="flex items-center gap-2.5">
                        <Share2 size={14} className="text-[var(--wikilink)]" />
                        <span className="font-medium text-[var(--text-primary)]">{t('graph')}</span>
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-text)]">Vault</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Keyboard Footer */}
              <div className="px-4 py-2.5 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5"><Kbd>↵</Kbd> Open</span>
                  <span className="inline-flex items-center gap-1.5"><Kbd>⌘K</Kbd> Toggle</span>
                </div>
                <span className="font-mono text-[10.5px]">ShareItUp Vault</span>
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
                placeholder="Algo Club, SecOps Vault…"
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
