import React, { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import {
  Shield,
  Monitor,
  UserPlus,
  Check,
  Loader2,
  Key,
  Bell,
  Download,
  Trash2,
  Copy,
  RefreshCw,
  Users,
  Search,
  History,
  Link2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Camera,
} from 'lucide-react'
import {
  api,
  CalendarSettings,
  NotifPrefs,
  TeamAdminSnapshot,
  TOTPSetupResponse,
  User,
} from '../lib/api'
import { Locale, useI18n } from '../i18n'
import { Avatar, Badge, Modal } from '../components/UI'
import { OTPInput6 } from './AuthPage'

const AVATAR_SWATCHES = ['#0b6bde', '#14a44d', '#7c4ddb', '#d97706', '#db2777', '#0891b2']

const TIMEZONES = [
  'Asia/Seoul',
  'Asia/Tashkent',
  'Europe/Moscow',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
]

function ToggleSwitch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

export function SettingsPage({
  teamId,
  user,
  dark,
  onToggleDark,
  onUserUpdate,
  onTeamsChanged,
  onSignedOut,
}: {
  teamId: string
  user: User
  dark: boolean
  onToggleDark: (next: boolean) => void
  onUserUpdate: (u: User) => void
  onTeamsChanged: (preferredTeamId?: string) => void
  onSignedOut: () => void
}) {
  const { t, locale, setLocale } = useI18n()
  const [tab, setTab] = useState<'profile' | 'availability' | 'security' | 'admin'>('profile')

  // Profile state (Screen 28)
  const [profUsername, setProfUsername] = useState(user.username || '')
  const [profName, setProfName] = useState(user.name)
  const [profBio, setProfBio] = useState(user.bio || '')
  const [profTz, setProfTz] = useState(user.timezone || 'Asia/Seoul')
  const [profColor, setProfColor] = useState(user.avatar_color || '#0b6bde')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarErr, setAvatarErr] = useState('')
  const avatarInputRef = useRef<HTMLInputElement | null>(null)
  const [notifPrefs, setNotifPrefs] = useState<NotifPrefs>(
    user.notif_prefs || { invites: true, tasks: true, progress: true, docs: true, sound: true }
  )
  const [profSaveState, setProfSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const profTimerRef = useRef<number | null>(null)

  // Password change
  const [curPw, setCurPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confPw, setConfPw] = useState('')
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pwLoading, setPwLoading] = useState(false)

  // Delete account modal
  const [showDelAcc, setShowDelAcc] = useState(false)
  const [delAccPw, setDelAccPw] = useState('')
  const [delAccErr, setDelAccErr] = useState('')

  // Availability & Pace state
  const [cal, setCal] = useState<CalendarSettings | null>(null)
  const [calSaveState, setCalSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const calTimerRef = useRef<number | null>(null)

  // Security & Google Authenticator 2FA state (Screen 29)
  const [sessions, setSessions] = useState<{ id: string; user_agent: string; ip: string; is_current?: boolean; created_at: string }[]>([])
  const [totpSetup, setTotpSetup] = useState<TOTPSetupResponse | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [totpErr, setTotpErr] = useState('')
  const [totpBusy, setTotpBusy] = useState(false)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [copiedKey, setCopiedKey] = useState(false)
  const [showDisable2FA, setShowDisable2FA] = useState(false)
  const [disPw, setDisPw] = useState('')
  const [disCode, setDisCode] = useState('')
  const [disErr, setDisErr] = useState('')

  // Team Admin state (Screen 31)
  const [adminSnap, setAdminSnap] = useState<TeamAdminSnapshot | null>(null)
  const [memberSearch, setMemberSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | 'admins'>('all')
  const [showInviteMem, setShowInviteMem] = useState(false)
  const [newMemEmail, setNewMemEmail] = useState('')
  const [newMemRole, setNewMemRole] = useState<'editor' | 'admin' | 'guest'>('editor')
  const [memErr, setMemErr] = useState('')
  const [teamNameDraft, setTeamNameDraft] = useState('')
  const [teamCopied, setTeamCopied] = useState(false)
  const [showTransfer, setShowTransfer] = useState(false)
  const [transferTo, setTransferTo] = useState('')
  const [showDeleteTeam, setShowDeleteTeam] = useState(false)
  const [delTeamConfirm, setDelTeamConfirm] = useState('')

  useEffect(() => {
    setProfUsername(user.username || '')
    setProfName(user.name)
    setProfBio(user.bio || '')
    setProfTz(user.timezone || 'Asia/Seoul')
    setProfColor(user.avatar_color || '#0b6bde')
    if (user.notif_prefs) setNotifPrefs(user.notif_prefs)
  }, [user.id])

  // Client-side square center-crop & compress to crisp 256x256 JPEG (~15KB) before upload
  const handleAvatarFile = async (file: File) => {
    setAvatarErr('')
    if (!file.type.startsWith('image/')) {
      setAvatarErr('Выберите изображение (PNG, JPG, WebP)')
      return
    }
    setAvatarBusy(true)
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const img = new Image()
          img.onload = () => {
            const size = 256
            const canvas = document.createElement('canvas')
            canvas.width = size
            canvas.height = size
            const ctx = canvas.getContext('2d')
            if (!ctx) return reject(new Error('Canvas error'))
            const minSide = Math.min(img.width, img.height)
            const sx = (img.width - minSide) / 2
            const sy = (img.height - minSide) / 2
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size)
            resolve(canvas.toDataURL('image/jpeg', 0.88))
          }
          img.onerror = () => reject(new Error('Failed to load image'))
          img.src = reader.result as string
        }
        reader.onerror = () => reject(new Error('Failed to read file'))
        reader.readAsDataURL(file)
      })
      const updated = await api.uploadAvatar(dataUrl)
      onUserUpdate(updated)
    } catch (ex: unknown) {
      setAvatarErr(ex instanceof Error ? ex.message : 'Upload failed')
    } finally {
      setAvatarBusy(false)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
    }
  }

  const handleRemoveAvatar = async () => {
    setAvatarBusy(true)
    setAvatarErr('')
    try {
      const updated = await api.deleteAvatar()
      onUserUpdate(updated)
    } catch (ex: unknown) {
      setAvatarErr(ex instanceof Error ? ex.message : 'Error')
    } finally {
      setAvatarBusy(false)
    }
  }

  const loadAdmin = async () => {
    if (!teamId) return
    try {
      const snap = await api.teamAdmin(teamId)
      setAdminSnap(snap)
      setTeamNameDraft(snap.team.name)
    } catch {
      setAdminSnap(null)
    }
  }

  useEffect(() => {
    api.calendar().then(setCal).catch(() => {})
    api.sessions().then(setSessions).catch(() => {})
    loadAdmin()
    return () => {
      if (calTimerRef.current) window.clearTimeout(calTimerRef.current)
      if (profTimerRef.current) window.clearTimeout(profTimerRef.current)
    }
  }, [teamId])

  // Auto-save Profile helper
  const scheduleProfileSave = (patch: Record<string, unknown>) => {
    setProfSaveState('saving')
    if (profTimerRef.current) window.clearTimeout(profTimerRef.current)
    profTimerRef.current = window.setTimeout(async () => {
      try {
        const updated = await api.updateProfile(patch)
        onUserUpdate(updated)
        setProfSaveState('saved')
      } catch {
        setProfSaveState('error')
      }
    }, 550)
  }

  const updateCal = (next: CalendarSettings) => {
    setCal(next)
    setCalSaveState('saving')
    if (calTimerRef.current) window.clearTimeout(calTimerRef.current)
    calTimerRef.current = window.setTimeout(async () => {
      try {
        await api.saveCalendar(next)
        setCalSaveState('saved')
      } catch {
        setCalSaveState('error')
      }
    }, 550)
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault()
    setPwMsg(null)
    if (newPw.length < 8) {
      setPwMsg({ ok: false, text: 'Password must be at least 8 characters' })
      return
    }
    if (newPw !== confPw) {
      setPwMsg({ ok: false, text: 'New passwords do not match' })
      return
    }
    setPwLoading(true)
    try {
      await api.changePassword(curPw, newPw)
      setCurPw('')
      setNewPw('')
      setConfPw('')
      setPwMsg({ ok: true, text: 'Password updated ✓' })
    } catch (ex: unknown) {
      setPwMsg({ ok: false, text: ex instanceof Error ? ex.message : 'Failed' })
    } finally {
      setPwLoading(false)
    }
  }

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    setDelAccErr('')
    try {
      await api.deleteAccount(delAccPw)
      onSignedOut()
    } catch (ex: unknown) {
      setDelAccErr(ex instanceof Error ? ex.message : 'Invalid password')
    }
  }

  // Google Authenticator 2FA handlers
  const begin2FASetup = async () => {
    setTotpErr('')
    setTotpCode('')
    setRecoveryCodes([])
    setTotpBusy(true)
    try {
      const res = await api.setup2FA()
      setTotpSetup(res)
      const url = await QRCode.toDataURL(res.otpauth_url, {
        width: 220,
        margin: 2,
        color: { dark: '#111319', light: '#ffffff' },
      })
      setQrDataUrl(url)
    } catch (ex: unknown) {
      setTotpErr(ex instanceof Error ? ex.message : 'Could not start 2FA setup')
    } finally {
      setTotpBusy(false)
    }
  }

  const confirm2FASetup = async (e: React.FormEvent) => {
    e.preventDefault()
    setTotpErr('')
    setTotpBusy(true)
    try {
      const res = await api.confirm2FA(totpCode)
      setRecoveryCodes(res.recovery_codes)
      setTotpSetup(null)
      setTotpCode('')
      onUserUpdate({ ...user, totp_enabled: true })
    } catch (ex: unknown) {
      setTotpErr(ex instanceof Error ? ex.message : 'Invalid 6-digit code — check your phone clock')
    } finally {
      setTotpBusy(false)
    }
  }

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault()
    setDisErr('')
    try {
      await api.disable2FA(disPw, disCode)
      setShowDisable2FA(false)
      setDisPw('')
      setDisCode('')
      setRecoveryCodes([])
      onUserUpdate({ ...user, totp_enabled: false })
    } catch (ex: unknown) {
      setDisErr(ex instanceof Error ? ex.message : 'Invalid password or code')
    }
  }

  const downloadRecoveryTxt = () => {
    const content = `ShareItUp Recovery Codes (${user.email})\nSave these in a safe place. Each code works once.\n\n${recoveryCodes.join('\n')}\n`
    const blob = new Blob([content], { type: 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'shareitup-recovery-codes.txt'
    a.click()
  }

  // Team Admin handlers
  const myRole = adminSnap?.team.my_role || 'member'
  const isAdmin = myRole === 'owner' || myRole === 'admin'
  const isOwner = myRole === 'owner'
  const inviteLink = adminSnap?.team.invite_code ? `${window.location.origin}/join/${adminSnap.team.invite_code}` : ''

  const handleTeamPolicy = async (patch: Record<string, unknown>) => {
    if (!teamId || !isAdmin) return
    await api.updateTeam(teamId, patch)
    await loadAdmin()
    onTeamsChanged(teamId)
  }

  const handleRenameTeam = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!teamNameDraft.trim() || !isAdmin) return
    await handleTeamPolicy({ name: teamNameDraft.trim() })
  }

  const handleResetInviteLink = async () => {
    if (!teamId || !isAdmin) return
    await api.resetInviteLink(teamId)
    await loadAdmin()
  }

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault()
    setMemErr('')
    try {
      await api.addMember(teamId, newMemEmail, newMemRole)
      setNewMemEmail('')
      setShowInviteMem(false)
      await loadAdmin()
      onTeamsChanged(teamId)
    } catch (ex: unknown) {
      setMemErr(ex instanceof Error ? ex.message : 'User not found — ask them to sign up or share the invite link')
    }
  }

  const handleRoleChange = async (userId: string, role: string) => {
    await api.updateMemberRole(teamId, userId, role)
    await loadAdmin()
  }

  const handleRemoveMember = async (userId: string) => {
    await api.removeMember(teamId, userId)
    await loadAdmin()
    onTeamsChanged(teamId)
  }

  const handleTransferOwnership = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!transferTo) return
    await api.transferOwnership(teamId, transferTo)
    setShowTransfer(false)
    await loadAdmin()
    onTeamsChanged(teamId)
  }

  const handleDeleteTeam = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!adminSnap || delTeamConfirm !== adminSnap.team.name) return
    await api.deleteTeam(teamId)
    setShowDeleteTeam(false)
    setDelTeamConfirm('')
    onTeamsChanged()
  }

  const filteredMembers = useMemo(() => {
    if (!adminSnap) return []
    const q = memberSearch.trim().toLowerCase()
    return adminSnap.members.filter((m) => {
      if (roleFilter === 'admins' && m.role !== 'owner' && m.role !== 'admin') return false
      if (!q) return true
      return m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)
    })
  }, [adminSnap, memberSearch, roleFilter])

  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const totalWk = cal ? days.reduce((s, d) => s + (cal.weekly_hours[d] || 0), 0) : 0
  const activeSaveState = tab === 'profile' ? profSaveState : tab === 'availability' ? calSaveState : 'idle'

  return (
    <div className="flex flex-col h-full">
      {/* Top Bar */}
      <div className="h-[52px] px-4 md:px-6 border-b border-[var(--border-default)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-[var(--text-secondary)]">{t('settings')}</span>
          <span className="text-[var(--text-tertiary)]">/</span>
          <span className="font-semibold truncate">
            {tab === 'profile'
              ? t('profileTab')
              : tab === 'availability'
              ? t('availabilityTitle')
              : tab === 'security'
              ? t('googleAuthTitle')
              : `${t('teamAdminTab')}${adminSnap ? ` · ${adminSnap.team.name}` : ''}`}
          </span>
          {tab === 'admin' && adminSnap && (
            <Badge tone={isOwner ? 'purple' : isAdmin ? 'accent' : 'neutral'}>{adminSnap.team.my_role}</Badge>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(tab === 'profile' || tab === 'availability') && (
            <div className="text-xs flex items-center gap-1.5 text-[var(--text-secondary)]">
              {activeSaveState === 'saving' && (
                <>
                  <Loader2 size={13} className="animate-spin text-[var(--accent)]" />
                  <span>{t('saving')}</span>
                </>
              )}
              {activeSaveState === 'saved' && (
                <span className="inline-flex items-center gap-1 text-[var(--success)] font-medium">
                  <Check size={13} /> {t('saved')}
                </span>
              )}
              {activeSaveState === 'error' && <span className="text-[var(--danger)]">{t('saveFailed')}</span>}
            </div>
          )}

          {tab === 'admin' && isAdmin && (
            <>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(inviteLink)
                  setTeamCopied(true)
                  setTimeout(() => setTeamCopied(false), 1800)
                }}
                className="h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Link2 size={13} /> <span className="hidden sm:inline">{teamCopied ? 'Copied ✓' : t('copyInviteLink')}</span>
              </button>
              <button
                onClick={() => {
                  setMemErr('')
                  setShowInviteMem(true)
                }}
                className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <UserPlus size={13} /> <span className="hidden sm:inline">{t('addMember')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="px-4 md:px-8 pt-3.5 border-b border-[var(--border-default)] flex gap-6 overflow-x-auto shrink-0">
        {(
          [
            ['profile', t('profileTab')],
            ['availability', t('availabilityTitle')],
            ['security', t('security')],
            ['admin', t('teamAdminTab')],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`pb-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
              tab === k
                ? 'border-[var(--accent)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
        {/* ================= TAB 1: PROFILE SETTINGS (Figma Screen 28) ================= */}
        {tab === 'profile' && (
          <div className="max-w-5xl grid lg:grid-cols-[1fr_360px] gap-6 items-start">
            <div className="space-y-5">
              {/* Profile Identity Card */}
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{t('yourProfile')}</h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      How teammates see you in tracks, live cursors, and Git commits.
                    </p>
                  </div>
                  <Badge tone="success">Verified email</Badge>
                </div>

                {/* Avatar Photo Upload & Color Swatch Picker */}
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="relative group">
                    <Avatar name={profName || user.name} src={user.avatar_url} color={profColor} size={68} />
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => avatarInputRef.current?.click()}
                      title={t('uploadPhoto')}
                      className="absolute inset-0 rounded-full bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity cursor-pointer"
                    >
                      {avatarBusy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                    </button>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void handleAvatarFile(f)
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => avatarInputRef.current?.click()}
                        className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Camera size={13} className="text-[var(--accent)]" />
                        {avatarBusy ? '…' : t('uploadPhoto')}
                      </button>
                      {user.avatar_url && (
                        <button
                          type="button"
                          disabled={avatarBusy}
                          onClick={handleRemoveAvatar}
                          className="h-8 px-2.5 rounded-md text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        >
                          {t('removePhoto')}
                        </button>
                      )}
                    </div>
                    {avatarErr && <div className="text-xs text-[var(--danger)]">{avatarErr}</div>}
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[var(--text-tertiary)]">Cursor color:</span>
                      {AVATAR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            setProfColor(hex)
                            scheduleProfileSave({ avatar_color: hex })
                          }}
                          className={`w-5 h-5 rounded-full transition-transform ${
                            profColor === hex ? 'ring-2 ring-offset-2 ring-[var(--text-primary)] scale-110' : 'hover:scale-105'
                          }`}
                          style={{ background: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Form Grid */}
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('fullName')}</label>
                    <input
                      value={profName}
                      onChange={(e) => {
                        setProfName(e.target.value)
                        if (e.target.value.trim()) scheduleProfileSave({ name: e.target.value })
                      }}
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('bioLabel')}</label>
                    <input
                      value={profBio}
                      onChange={(e) => {
                        setProfBio(e.target.value)
                        scheduleProfileSave({ bio: e.target.value })
                      }}
                      placeholder="Go Systems & Distributed Algorithms"
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('username')}</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-tertiary)] select-none">@</span>
                      <input
                        value={profUsername}
                        onChange={(e) => {
                          const v = e.target.value.replace(/^@+/, '').toLowerCase()
                          setProfUsername(v)
                          if (/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(v)) {
                            scheduleProfileSave({ username: v })
                          }
                        }}
                        placeholder="ferdavs"
                        className="w-full h-9 pl-7 pr-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('timezoneLabel')}</label>
                    <select
                      value={profTz}
                      onChange={(e) => {
                        setProfTz(e.target.value)
                        scheduleProfileSave({ timezone: e.target.value })
                      }}
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                    >
                      {TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Language + Appearance */}
                <div className="flex flex-wrap gap-6 pt-1">
                  <div>
                    <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">{t('interfaceLanguage')}</div>
                    <div className="inline-flex rounded-lg p-0.5 bg-[var(--bg-subtle)] border border-[var(--border-default)] text-xs">
                      {(['en', 'ru', 'ko'] as Locale[]).map((l) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => {
                            setLocale(l)
                            api.setLocale(l).catch(() => {})
                            scheduleProfileSave({ locale: l })
                          }}
                          className={`px-3 py-1 rounded-md font-medium uppercase ${
                            locale === l ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">{t('appearance')}</div>
                    <div className="inline-flex rounded-lg p-0.5 bg-[var(--bg-subtle)] border border-[var(--border-default)] text-xs">
                      <button
                        type="button"
                        onClick={() => onToggleDark(false)}
                        className={`px-3 py-1 rounded-md font-medium ${
                          !dark ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {t('lightMode')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleDark(true)}
                        className={`px-3 py-1 rounded-md font-medium ${
                          dark ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {t('darkMode')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Change Password Card */}
              <form
                onSubmit={handlePasswordChange}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Key size={15} className="text-[var(--accent)]" /> {t('changePassword')}
                  </div>
                  <Badge tone="neutral">Argon2id hashed</Badge>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">{t('currentPassword')}</label>
                    <input
                      required
                      type="password"
                      value={curPw}
                      onChange={(e) => setCurPw(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">{t('newPassword')}</label>
                    <input
                      required
                      type="password"
                      minLength={8}
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      placeholder="Min 8 chars"
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">{t('confirmPassword')}</label>
                    <input
                      required
                      type="password"
                      minLength={8}
                      value={confPw}
                      onChange={(e) => setConfPw(e.target.value)}
                      placeholder="Repeat"
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="text-xs">
                    {pwMsg ? (
                      <span className={pwMsg.ok ? 'text-[var(--success)] font-medium' : 'text-[var(--danger)]'}>{pwMsg.text}</span>
                    ) : (
                      <span className="text-[var(--text-tertiary)]">Minimum 8 characters.</span>
                    )}
                  </div>
                  <button
                    disabled={pwLoading}
                    className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium"
                  >
                    {pwLoading ? '…' : t('updatePassword')}
                  </button>
                </div>
              </form>
            </div>

            {/* Right Column: Notification Preferences + Account Data / Danger Zone */}
            <div className="space-y-5">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Bell size={15} className="text-[var(--accent)]" /> {t('notifications')}
                </div>
                {(
                  [
                    ['invites', 'Track invitations', 'Instant popup when invited to a track'],
                    ['tasks', 'Task assignments (Jira)', 'When someone assigns a task to you'],
                    ['progress', 'Teammate progress updates', 'Live feed when teammates update %'],
                    ['docs', 'Document commits & edits', 'Named Git revisions on shared docs'],
                    ['sound', 'Notification chime sound', 'Play subtle ping on real-time alerts'],
                  ] as [keyof NotifPrefs, string, string][]
                ).map(([key, title, sub]) => (
                  <div key={key} className="flex items-center justify-between gap-3 py-1.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{title}</div>
                      <div className="text-[11px] text-[var(--text-tertiary)]">{sub}</div>
                    </div>
                    <ToggleSwitch
                      checked={notifPrefs[key]}
                      onChange={(v) => {
                        const next = { ...notifPrefs, [key]: v }
                        setNotifPrefs(next)
                        if (key === 'sound') localStorage.setItem('shareitup_muted', v ? '0' : '1')
                        scheduleProfileSave({ notif_prefs: next })
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[var(--danger)]/50 bg-[var(--bg-surface)] p-5 space-y-3">
                <div className="text-sm font-semibold text-[var(--danger)]">Account Data &amp; {t('dangerZone')}</div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Export all your Markdown notes as an Obsidian .zip vault, or permanently delete your account.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/v1/vault/export?team_id=${teamId}`}
                    className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Download size={13} /> {t('exportVault')}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setDelAccPw('')
                      setDelAccErr('')
                      setShowDelAcc(true)
                    }}
                    className="h-8 px-3 rounded-md bg-[var(--danger-soft)] text-[var(--danger)] hover:opacity-90 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Trash2 size={13} /> Delete account
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: AVAILABILITY & PACE ================= */}
        {tab === 'availability' && cal && (
          <div className="max-w-4xl space-y-5">
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm">{t('weeklyHours')}</h3>
                <Badge tone="accent">
                  {totalWk.toFixed(1)} {locale === 'ko' ? '시간 / 주' : locale === 'ru' ? 'ч / нед' : 'h / week'}
                </Badge>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2.5">
                {days.map((d) => {
                  const dayLabels: Record<string, Record<Locale, string>> = {
                    mon: { en: 'MON', ru: 'ПН', ko: '월' },
                    tue: { en: 'TUE', ru: 'ВТ', ko: '화' },
                    wed: { en: 'WED', ru: 'СР', ko: '수' },
                    thu: { en: 'THU', ru: 'ЧТ', ko: '목' },
                    fri: { en: 'FRI', ru: 'ПТ', ko: '금' },
                    sat: { en: 'SAT', ru: 'СБ', ko: '토' },
                    sun: { en: 'SUN', ru: 'ВС', ko: '일' },
                  }
                  return (
                  <div key={d} className="flex flex-col items-center gap-2">
                    <span className="text-xs uppercase font-medium text-[var(--text-secondary)]">{dayLabels[d]?.[locale] ?? d}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="16"
                      value={cal.weekly_hours[d] ?? 0}
                      onChange={(e) =>
                        updateCal({ ...cal, weekly_hours: { ...cal.weekly_hours, [d]: parseFloat(e.target.value) || 0 } })
                      }
                      className="w-full h-9 text-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  )
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('wipLimit')}</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cal.wip_limit}
                  onChange={(e) => updateCal({ ...cal, wip_limit: Number(e.target.value) || 2 })}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('safetyBuffer')}</label>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={cal.safety_buffer_pct}
                  onChange={(e) => updateCal({ ...cal, safety_buffer_pct: Number(e.target.value) || 15 })}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('yourPace')} (×)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.4"
                  max="2.5"
                  value={cal.pace_factor}
                  onChange={(e) => updateCal({ ...cal, pace_factor: parseFloat(e.target.value) || 1 })}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: SECURITY & GOOGLE AUTHENTICATOR 2FA (Figma Screen 29) ================= */}
        {tab === 'security' && (
          <div className="max-w-5xl space-y-5">
            {/* Google Authenticator Setup & Status Card */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                    <Shield size={20} />
                  </div>
                  <div>
                    <div className="text-base font-semibold">{t('googleAuthTitle')}</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Protect your ShareItUp account with real RFC 6238 6-digit codes from Google Authenticator, Authy, or 1Password.
                    </div>
                  </div>
                </div>

                {user.totp_enabled ? (
                  <div className="flex items-center gap-2">
                    <Badge tone="success">
                      <CheckCircle2 size={12} className="mr-1" /> Protected via Google Authenticator
                    </Badge>
                    <button
                      onClick={() => {
                        setDisPw('')
                        setDisCode('')
                        setDisErr('')
                        setShowDisable2FA(true)
                      }}
                      className="h-8 px-3 rounded-md bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium"
                    >
                      Disable 2FA
                    </button>
                  </div>
                ) : !totpSetup ? (
                  <button
                    disabled={totpBusy}
                    onClick={begin2FASetup}
                    className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Shield size={14} /> {totpBusy ? '…' : t('googleAuthSetupBtn')}
                  </button>
                ) : (
                  <Badge tone="warning">Setup in progress</Badge>
                )}
              </div>

              {totpErr && (
                <div className="p-3 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium">{totpErr}</div>
              )}

              {/* Active 2-Step QR + Verify Wizard */}
              {totpSetup && (
                <div className="grid md:grid-cols-[280px_1fr] gap-5 pt-1">
                  {/* Step 1: Real Scannable QR Code */}
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-sidebar)] p-4 flex flex-col items-center gap-3 text-center">
                    <div className="flex items-center gap-2">
                      <Badge tone="accent">Step 1</Badge>
                      <span className="text-xs font-semibold">Scan QR Code</span>
                    </div>
                    {qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt="Google Authenticator QR Code"
                        className="w-44 h-44 rounded-xl border border-[var(--border-strong)] bg-white p-1.5"
                      />
                    )}
                    <div className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                      <code className="text-[11px] font-mono truncate">{totpSetup.formatted_secret}</code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(totpSetup.secret)
                          setCopiedKey(true)
                          setTimeout(() => setCopiedKey(false), 1800)
                        }}
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline shrink-0"
                      >
                        {copiedKey ? 'Copied ✓' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--text-tertiary)]">
                      Open Google Authenticator → <b>+</b> → Scan QR code
                    </p>
                  </div>

                  {/* Step 2: Enter 6-Digit Verification Code */}
                  <form
                    onSubmit={confirm2FASetup}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-sidebar)] p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Badge tone="accent">Step 2</Badge>
                        <span className="text-xs font-semibold">Verify 6-Digit Code</span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Enter the 6-digit code shown in Google Authenticator for <b>{totpSetup.account}</b> to complete binding.
                      </p>
                      <div className="py-2 flex justify-start">
                        <OTPInput6 value={totpCode} onChange={setTotpCode} disabled={totpBusy} />
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                        <Clock size={12} /> Codes refresh every 30s · Works with Google Auth, Authy &amp; 1Password
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <button
                        disabled={totpBusy || totpCode.length < 6}
                        className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-50"
                      >
                        {totpBusy ? '…' : t('verifyEnable2FA')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTotpSetup(null)
                          setTotpCode('')
                          setTotpErr('')
                        }}
                        className="h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Step 3: One-Time Recovery Codes (shown right after confirming 2FA) */}
              {recoveryCodes.length > 0 && (
                <div className="rounded-xl border border-[var(--success)] bg-[var(--success-soft)]/50 p-5 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="success">Step 3</Badge>
                      <span className="text-sm font-semibold">{t('recoveryCodesTitle')}</span>
                    </div>
                    <Badge tone="warning">
                      <AlertTriangle size={11} className="mr-1" /> Save these now — shown once
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Google Authenticator is now active! Store these 8 one-time recovery codes safely in case you lose access to your phone.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] font-mono text-xs">
                    {recoveryCodes.map((c) => (
                      <div key={c} className="px-2 py-1 rounded bg-[var(--bg-sidebar)] text-center font-semibold">
                        {c}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(recoveryCodes.join('\n'))}
                      className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Copy size={13} /> Copy all
                    </button>
                    <button
                      type="button"
                      onClick={downloadRecoveryTxt}
                      className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Download size={13} /> Download .txt
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Active Sessions Card */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-semibold">
                  {t('activeSessions')} ({sessions.length})
                </h3>
                {sessions.length > 1 && (
                  <button
                    onClick={async () => {
                      await api.revokeOtherSessions()
                      setSessions(await api.sessions())
                    }}
                    className="h-8 px-3 rounded-md bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium"
                  >
                    {t('revokeOtherSessions')}
                  </button>
                )}
              </div>
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-2.5 border-t border-[var(--border-default)] text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Monitor size={16} className="text-[var(--text-secondary)] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium flex items-center gap-2 flex-wrap">
                        <span className="truncate max-w-md">{s.user_agent || 'Browser session'}</span>
                        {s.is_current && <Badge tone="success">{t('currentSession')}</Badge>}
                      </div>
                      <div className="text-[var(--text-tertiary)]">
                        {s.ip} · {new Date(s.created_at).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  {!s.is_current && (
                    <button
                      onClick={async () => {
                        await api.revokeSession(s.id)
                        setSessions(sessions.filter((x) => x.id !== s.id))
                      }}
                      className="text-[var(--danger)] hover:underline shrink-0"
                    >
                      {t('revoke')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 4: TEAM ADMIN PANEL (Figma Screen 31) ================= */}
        {tab === 'admin' && adminSnap && (
          <div className="max-w-6xl space-y-5">
            {/* KPI Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">Team Members</div>
                <div className="text-2xl font-bold text-[var(--accent)] mt-0.5">{adminSnap.stats.member_count}</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {adminSnap.stats.admin_count} Admins · {adminSnap.stats.member_count - adminSnap.stats.admin_count} Members
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">2FA Coverage</div>
                <div className="text-2xl font-bold text-[var(--success)] mt-0.5">
                  {adminSnap.stats.member_count > 0
                    ? Math.round((adminSnap.stats.totp_count / adminSnap.stats.member_count) * 100)
                    : 0}
                  %
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {adminSnap.stats.totp_count} of {adminSnap.stats.member_count} use Google Auth
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">Active Tracks</div>
                <div className="text-2xl font-bold text-[var(--purple)] mt-0.5">{adminSnap.stats.track_count}</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">APS scheduled &amp; tracked</div>
              </div>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">Team Documents</div>
                <div className="text-2xl font-bold text-[var(--text-primary)] mt-0.5">{adminSnap.stats.doc_count}</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">Real-time Yjs &amp; Git diffs</div>
              </div>
            </div>

            {/* 2-Column Admin Workspace */}
            <div className="grid xl:grid-cols-[1fr_360px] gap-5 items-start">
              {/* Left: Members & Roles Table */}
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Users size={16} className="text-[var(--accent)]" /> Members &amp; Roles
                    <Badge tone="neutral">{adminSnap.members.length}</Badge>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]">
                      <Search size={13} className="text-[var(--text-tertiary)]" />
                      <input
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="Filter members…"
                        className="bg-transparent text-xs outline-none w-36"
                      />
                    </div>
                    <button
                      onClick={() => setRoleFilter('all')}
                      className={`h-7 px-2.5 rounded-md text-xs font-medium ${
                        roleFilter === 'all' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      All ({adminSnap.members.length})
                    </button>
                    <button
                      onClick={() => setRoleFilter('admins')}
                      className={`h-7 px-2.5 rounded-md text-xs font-medium ${
                        roleFilter === 'admins' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Admins ({adminSnap.stats.admin_count})
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--border-default)]">
                  {filteredMembers.map((m) => {
                    const isSelf = m.user_id === user.id
                    const isRowOwner = m.role === 'owner'
                    return (
                      <div key={m.user_id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={m.name} src={m.avatar_url} color={m.avatar_color} size={32} />
                          <div className="min-w-0">
                            <div className="text-sm font-medium truncate">
                              {m.name} {isSelf && <span className="text-xs text-[var(--text-tertiary)]">(you)</span>}
                            </div>
                            <div className="text-xs text-[var(--text-tertiary)] truncate">@{m.username || m.email}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 flex-wrap">
                          {isRowOwner || !isAdmin || isSelf ? (
                            <Badge tone={isRowOwner ? 'purple' : m.role === 'admin' ? 'accent' : m.role === 'guest' ? 'warning' : 'neutral'}>
                              {isRowOwner ? t('roleOwner') : m.role === 'admin' ? t('roleAdmin') : m.role === 'guest' ? t('roleGuest') : t('roleEditor')}
                            </Badge>
                          ) : (
                            <select
                              value={m.role === 'member' ? 'editor' : m.role}
                              onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
                              className="h-7 px-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-medium"
                            >
                              <option value="admin">{t('roleAdmin')}</option>
                              <option value="editor">{t('roleEditor')}</option>
                              <option value="guest">{t('roleGuest')}</option>
                            </select>
                          )}

                          <Badge tone={m.totp_enabled ? 'success' : 'warning'}>
                            2FA {m.totp_enabled ? 'On' : 'Off'}
                          </Badge>

                          {isAdmin && !isRowOwner && !isSelf && (
                            <button
                              onClick={() => handleRemoveMember(m.user_id)}
                              className="text-xs font-medium text-[var(--danger)] hover:underline"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Right Column: Workspace Policies + Invite Link + Audit Log + Danger Zone */}
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
                  <div className="text-sm font-semibold">Workspace &amp; Access Policies</div>

                  <form onSubmit={handleRenameTeam} className="flex gap-2">
                    <input
                      disabled={!isAdmin}
                      value={teamNameDraft}
                      onChange={(e) => setTeamNameDraft(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-medium disabled:opacity-60"
                    />
                    {isAdmin && (
                      <button className="h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--accent)]">
                        Rename
                      </button>
                    )}
                  </form>

                  {/* Shareable Invite Link */}
                  {inviteLink && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[var(--text-tertiary)]">Shareable Team Invite Link</div>
                      <div className="flex items-center gap-1.5 p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-sidebar)]">
                        <code className="flex-1 text-[11px] font-mono truncate text-[var(--text-secondary)]">{inviteLink}</code>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(inviteLink)
                            setTeamCopied(true)
                            setTimeout(() => setTeamCopied(false), 1800)
                          }}
                          className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--accent)]"
                          title="Copy link"
                        >
                          {teamCopied ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={handleResetInviteLink}
                            className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                            title="Rotate invite link"
                          >
                            <RefreshCw size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Policy toggles */}
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span>Allow invite link joins</span>
                      <ToggleSwitch
                        disabled={!isAdmin}
                        checked={!!adminSnap.team.allow_link_join}
                        onChange={(v) => handleTeamPolicy({ allow_link_join: v })}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span>Require 2FA for Admins</span>
                      <ToggleSwitch
                        disabled={!isAdmin}
                        checked={!!adminSnap.team.require_admin_2fa}
                        onChange={(v) => handleTeamPolicy({ require_admin_2fa: v })}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span>Members can create tracks</span>
                      <ToggleSwitch
                        disabled={!isAdmin}
                        checked={!!adminSnap.team.members_can_create_tracks}
                        onChange={(v) => handleTeamPolicy({ members_can_create_tracks: v })}
                      />
                    </div>
                  </div>
                </div>

                {/* Admin Audit Log */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <History size={14} className="text-[var(--accent)]" /> {t('recentAdminActivity')}
                  </div>
                  {adminSnap.audit_logs.length === 0 ? (
                    <p className="text-xs text-[var(--text-tertiary)]">No admin actions logged yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {adminSnap.audit_logs.map((l) => (
                        <div key={l.id} className="flex items-start justify-between gap-2 text-xs">
                          <span className="text-[var(--text-secondary)]">
                            <b className="text-[var(--text-primary)]">{l.actor_name}</b> {l.action}
                          </span>
                          <span className="text-[10px] text-[var(--text-tertiary)] whitespace-nowrap shrink-0">
                            {new Date(l.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Owner Danger Zone */}
                {isOwner && (
                  <div className="rounded-xl border border-[var(--danger)]/50 bg-[var(--bg-surface)] p-4 space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--danger)]">{t('dangerZone')}</div>
                    <div className="flex flex-wrap gap-2">
                      {adminSnap.members.filter((m) => m.user_id !== user.id).length > 0 && (
                        <button
                          onClick={() => {
                            const firstOther = adminSnap.members.find((m) => m.user_id !== user.id)
                            setTransferTo(firstOther?.user_id || '')
                            setShowTransfer(true)
                          }}
                          className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-medium hover:bg-[var(--bg-hover)]"
                        >
                          Transfer ownership
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setDelTeamConfirm('')
                          setShowDeleteTeam(true)
                        }}
                        className="h-8 px-3 rounded-md bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Trash2 size={13} /> Delete team
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Invite Member to Team */}
      {showInviteMem && (
        <Modal title={t('addMember')} subtitle={adminSnap?.team.name} onClose={() => setShowInviteMem(false)}>
          <form onSubmit={handleAddMember} className="space-y-4">
            {memErr && <div className="p-2.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">{memErr}</div>}
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('username')}</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-tertiary)] select-none">@</span>
                <input
                  required
                  type="text"
                  value={newMemEmail}
                  onChange={(e) => setNewMemEmail(e.target.value.replace(/^@+/, ''))}
                  placeholder="teammate (или email)"
                  className="w-full h-9 pl-7 pr-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Role</label>
              <select
                value={newMemRole}
                onChange={(e) => setNewMemRole(e.target.value as 'editor' | 'admin' | 'guest')}
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              >
                <option value="editor">{t('roleEditor')} — edit docs, items &amp; plans</option>
                <option value="admin">{t('roleAdmin')} — full team &amp; role control</option>
                <option value="guest">{t('roleGuest')} — view &amp; copy knowledge only</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowInviteMem(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-md bg-[var(--accent)] text-white text-sm font-medium">{t('addMember')}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Disable 2FA Verification */}
      {showDisable2FA && (
        <Modal title="Disable Google Authenticator 2FA" onClose={() => setShowDisable2FA(false)}>
          <form onSubmit={handleDisable2FA} className="space-y-4">
            {disErr && <div className="p-2.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">{disErr}</div>}
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('currentPassword')}</label>
              <input
                required
                type="password"
                value={disPw}
                onChange={(e) => setDisPw(e.target.value)}
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">6-Digit Code or Recovery Code</label>
              <input
                required
                value={disCode}
                onChange={(e) => setDisCode(e.target.value)}
                placeholder="123456 or XXXX-XXXX"
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowDisable2FA(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-md bg-[var(--danger)] text-white text-sm font-medium">Disable 2FA</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Transfer Ownership */}
      {showTransfer && adminSnap && (
        <Modal title="Transfer Team Ownership" subtitle="You will become an Admin after transfer." onClose={() => setShowTransfer(false)}>
          <form onSubmit={handleTransferOwnership} className="space-y-4">
            <select
              value={transferTo}
              onChange={(e) => setTransferTo(e.target.value)}
              className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
            >
              {adminSnap.members
                .filter((m) => m.user_id !== user.id)
                .map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.name} ({m.email})
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowTransfer(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-md bg-[var(--accent)] text-white text-sm font-medium">Transfer</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Delete Team */}
      {showDeleteTeam && adminSnap && (
        <Modal title="Delete Team" subtitle={`Type "${adminSnap.team.name}" to permanently delete this team.`} onClose={() => setShowDeleteTeam(false)}>
          <form onSubmit={handleDeleteTeam} className="space-y-4">
            <input
              required
              value={delTeamConfirm}
              onChange={(e) => setDelTeamConfirm(e.target.value)}
              placeholder={adminSnap.team.name}
              className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowDeleteTeam(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button
                disabled={delTeamConfirm !== adminSnap.team.name}
                className="h-9 px-4 rounded-md bg-[var(--danger)] text-white text-sm font-medium disabled:opacity-50"
              >
                Delete permanently
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Delete Account */}
      {showDelAcc && (
        <Modal title="Delete Your Account" subtitle="This permanently deletes your account and sessions." onClose={() => setShowDelAcc(false)}>
          <form onSubmit={handleDeleteAccount} className="space-y-4">
            {delAccErr && <div className="p-2.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">{delAccErr}</div>}
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Confirm your password</label>
              <input
                required
                type="password"
                value={delAccPw}
                onChange={(e) => setDelAccPw(e.target.value)}
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowDelAcc(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-md bg-[var(--danger)] text-white text-sm font-medium">Delete account</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
