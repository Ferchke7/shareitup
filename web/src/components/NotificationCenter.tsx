import React, { useEffect, useRef, useState } from 'react'
import {
  Bell,
  Mail,
  Check,
  X,
  UserCheck,
  Briefcase,
  TrendingUp,
  FileText,
  Volume2,
  VolumeX,
  CheckCheck,
  Sparkles,
  ArrowRight,
} from 'lucide-react'
import { AppNotification } from '../lib/api'
import { useI18n } from '../i18n'
import { Avatar } from './UI'

export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, now)
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.09)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.25)
    window.setTimeout(() => void ctx.close().catch(() => {}), 400)
  } catch {
    // ignore autoplay restriction before first user interaction
  }
}

function kindMeta(kind: string): { icon: React.ComponentType<{ size?: number; className?: string }>; bg: string; color: string } {
  switch (kind) {
    case 'invite':
      return { icon: Mail, bg: 'var(--accent-soft)', color: 'var(--accent)' }
    case 'invite_accepted':
      return { icon: UserCheck, bg: 'var(--success-soft)', color: 'var(--success)' }
    case 'task_assigned':
    case 'task_updated':
      return { icon: Briefcase, bg: 'var(--purple-soft)', color: 'var(--purple)' }
    case 'progress':
      return { icon: TrendingUp, bg: 'var(--success-soft)', color: 'var(--success)' }
    case 'doc_created':
    case 'doc_updated':
      return { icon: FileText, bg: 'var(--accent-soft)', color: 'var(--accent)' }
    default:
      return { icon: Sparkles, bg: 'var(--bg-subtle)', color: 'var(--text-secondary)' }
  }
}

function useRelativeTime() {
  const { t } = useI18n()
  return (iso: string) => {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
    if (diffSec < 45) return t('justNow')
    const mins = Math.floor(diffSec / 60)
    if (mins < 60) return `${mins} ${t('minAgo')}`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs} ${t('hrAgo')}`
    return new Date(iso).toLocaleDateString()
  }
}

interface BellProps {
  notifications: AppNotification[]
  connected: boolean
  muted: boolean
  onToggleMute: () => void
  onMarkRead: (id: string) => void
  onMarkAllRead: () => void
  onOpen: (n: AppNotification) => void
  onRespondInvite: (inviteId: string, action: 'accepted' | 'declined', notifId: string, trackId?: string) => void
  align?: 'left' | 'right'
}

export function NotificationBell({
  notifications,
  connected,
  muted,
  onToggleMute,
  onMarkRead,
  onMarkAllRead,
  onOpen,
  onRespondInvite,
  align = 'right',
}: BellProps) {
  const { t } = useI18n()
  const rel = useRelativeTime()
  const [open, setOpen] = useState(false)
  const [handledInvites, setHandledInvites] = useState<Record<string, 'accepted' | 'declined'>>({})
  const wrapRef = useRef<HTMLDivElement>(null)

  const unread = notifications.filter((n) => !n.is_read).length

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={t('notifications')}
        className={`relative w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
          open
            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Bell size={15} />
        {unread > 0 ? (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : connected ? (
          <span
            className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--success)]"
            title={t('liveSync')}
          />
        ) : null}
      </button>

      {open && (
        <div
          className={`fixed sm:absolute top-14 sm:top-10 left-3 right-3 sm:left-auto sm:right-auto ${
            align === 'left' ? 'sm:left-0' : 'sm:right-0'
          } sm:w-[392px] max-h-[75vh] flex flex-col rounded-2xl ui-popover z-50 overflow-hidden`}
        >
          <div className="px-4 py-3 border-b border-[var(--border-default)] flex items-center justify-between gap-2 bg-[var(--bg-sidebar)]">
            <div className="flex items-center gap-2">
              <span className="text-[13.5px] font-semibold tracking-[-0.01em]">{t('notifications')}</span>
              {unread > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  {unread}
                </span>
              )}
              {connected && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--success-soft)] text-[10px] text-[var(--success)] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)] animate-pulse" />
                  {t('liveSync')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleMute}
                title={muted ? t('unmuteNotifications') : t('muteNotifications')}
                className="p-1.5 rounded-md text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-[11px] font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[var(--accent-soft)]"
                >
                  <CheckCheck size={13} /> {t('markAllRead')}
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-default)]">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-tertiary)] space-y-2">
                <Bell size={22} className="mx-auto opacity-40" />
                <p>{t('noNotifications')}</p>
              </div>
            ) : (
              notifications.map((n) => {
                const m = kindMeta(n.kind)
                const Icon = m.icon
                const invState = n.invite_id ? handledInvites[n.invite_id] : undefined
                return (
                  <div
                    key={n.id}
                    onClick={() => {
                      if (!n.is_read) onMarkRead(n.id)
                      setOpen(false)
                      onOpen(n)
                    }}
                    className={`p-3.5 flex items-start gap-3 cursor-pointer transition-colors hover:bg-[var(--bg-subtle)] ${
                      !n.is_read ? 'bg-[var(--accent-soft)]/35' : ''
                    }`}
                  >
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                      style={{ background: m.bg, color: m.color }}
                    >
                      <Icon size={15} />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold leading-snug text-[var(--text-primary)]">{n.title}</div>
                        <span className="text-[10px] text-[var(--text-tertiary)] whitespace-nowrap shrink-0">
                          {rel(n.created_at)}
                        </span>
                      </div>
                      {n.body && <div className="text-xs text-[var(--text-secondary)] line-clamp-2">{n.body}</div>}

                      {n.kind === 'invite' && n.invite_id && !invState && (
                        <div className="flex items-center gap-2 pt-1.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setHandledInvites((prev) => ({ ...prev, [n.invite_id!]: 'accepted' }))
                              setOpen(false)
                              onRespondInvite(n.invite_id!, 'accepted', n.id, n.track_id)
                            }}
                            className="h-7 px-2.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <Check size={12} /> {t('accept')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setHandledInvites((prev) => ({ ...prev, [n.invite_id!]: 'declined' }))
                              onRespondInvite(n.invite_id!, 'declined', n.id, n.track_id)
                            }}
                            className="h-7 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <X size={12} /> {t('decline')}
                          </button>
                        </div>
                      )}
                      {invState && (
                        <div className="text-[11px] font-medium text-[var(--success)] pt-0.5">
                          {invState === 'accepted' ? t('inviteAcceptedLabel') : t('inviteDeclinedLabel')}
                        </div>
                      )}
                    </div>
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0 mt-1.5" />}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

interface ToastStackProps {
  toasts: AppNotification[]
  onDismiss: (id: string) => void
  onOpen: (n: AppNotification) => void
  onRespondInvite: (inviteId: string, action: 'accepted' | 'declined', notifId: string, trackId?: string) => void
}

export function LiveToastStack({ toasts, onDismiss, onOpen, onRespondInvite }: ToastStackProps) {
  const { t } = useI18n()
  if (toasts.length === 0) return null

  return (
    <div className="fixed z-50 top-14 sm:top-auto sm:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:w-[370px] flex flex-col gap-2.5 pointer-events-none">
      {toasts.slice(0, 4).map((n) => {
        const m = kindMeta(n.kind)
        const Icon = m.icon
        return (
          <div
            key={n.id}
            className="pointer-events-auto animate-toast-in rounded-xl ui-popover overflow-hidden flex"
          >
            <div className="w-1 shrink-0 rounded-l-xl" style={{ background: m.color }} />
            <div className="flex-1 p-3.5 min-w-0 space-y-2">
              <div className="flex items-start gap-2.5">
                {n.actor_name ? (
                  <Avatar name={n.actor_name} size={28} />
                ) : (
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: m.bg, color: m.color }}
                  >
                    <Icon size={14} />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold leading-snug">{n.title}</div>
                  {n.body && <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2 mt-0.5">{n.body}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => onDismiss(n.id)}
                  className="p-1 -mr-1 -mt-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex items-center gap-2 pl-9">
                {n.kind === 'invite' && n.invite_id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onDismiss(n.id)
                        onRespondInvite(n.invite_id!, 'accepted', n.id, n.track_id)
                      }}
                      className="h-7 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <Check size={12} /> {t('accept')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDismiss(n.id)
                        onRespondInvite(n.invite_id!, 'declined', n.id, n.track_id)
                      }}
                      className="h-7 px-2.5 rounded-md border border-[var(--border-strong)] text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                    >
                      {t('decline')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onDismiss(n.id)
                      onOpen(n)
                    }}
                    className="h-7 px-2.5 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--accent)] inline-flex items-center gap-1"
                  >
                    {t('open')} <ArrowRight size={11} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
