import React, { useRef, useState } from 'react'
import { Layers, History, Lock, ArrowLeft } from 'lucide-react'
import { api, LoginChallengeResponse, User } from '../lib/api'
import { useI18n } from '../i18n'
import { Avatar, LangSwitcher, ProgressBar } from '../components/UI'

export function OTPInput6({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (next: string) => void
  disabled?: boolean
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '')

  const setDigit = (idx: number, ch: string) => {
    const clean = ch.replace(/\D/g, '')
    if (!clean) {
      const arr = [...digits]
      arr[idx] = ''
      onChange(arr.join(''))
      return
    }
    if (clean.length > 1) {
      onChange(clean.slice(0, 6))
      refs.current[Math.min(5, clean.length - 1)]?.focus()
      return
    }
    const arr = [...digits]
    arr[idx] = clean
    onChange(arr.join(''))
    if (idx < 5) refs.current[idx + 1]?.focus()
  }

  return (
    <div className="flex items-center justify-center gap-1.5 sm:gap-2">
      {digits.map((d, i) => (
        <React.Fragment key={i}>
          {i === 3 && <span className="text-[var(--text-tertiary)] font-medium px-0.5">–</span>}
          <input
            ref={(el) => {
              refs.current[i] = el
            }}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            disabled={disabled}
            value={d}
            onChange={(e) => setDigit(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !digits[i] && i > 0) {
                refs.current[i - 1]?.focus()
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
              if (pasted) {
                e.preventDefault()
                onChange(pasted)
                refs.current[Math.min(5, pasted.length - 1)]?.focus()
              }
            }}
            className="w-10 h-12 sm:w-11 sm:h-13 text-center font-mono text-lg font-bold rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-all"
          />
        </React.Fragment>
      ))}
    </div>
  )
}

export function AuthPage({ onAuth }: { onAuth: (u: User) => void }) {
  const { t, locale } = useI18n()
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  // Screen 30: Google Authenticator 2FA login challenge state
  const [challenge, setChallenge] = useState<LoginChallengeResponse | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [trustDevice, setTrustDevice] = useState(true)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setLoading(true)
    try {
      if (mode === 'login') {
        const res = await api.login(username, password)
        if ('requires_2fa' in res && res.requires_2fa) {
          setChallenge(res)
          setOtpCode('')
          setUseRecovery(false)
          return
        }
        onAuth(res as User)
      } else {
        const u = await api.signup(username, name || username, password, locale)
        onAuth(u)
      }
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Error')
    } finally {
      setLoading(false)
    }
  }

  const submit2FA = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!challenge) return
    setErr('')
    setLoading(true)
    try {
      const u = await api.login2FA(challenge.challenge_token, otpCode, trustDevice)
      onAuth(u)
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Invalid verification code')
    } finally {
      setLoading(false)
    }
  }

  // SCREEN 30 · Centered 2FA Verification Challenge (matches Figma Screen 30)
  if (challenge) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-[var(--bg-sidebar)] relative">
        <div className="absolute top-5 right-5">
          <LangSwitcher />
        </div>
        <div className="flex items-center gap-2.5 mb-5">
          <div className="w-8 h-8 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center">
            <Layers size={18} />
          </div>
          <span className="font-bold text-lg">ShareItUp</span>
        </div>

        <form
          onSubmit={submit2FA}
          className="w-full max-w-[440px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-7 sm:p-8 shadow-sm space-y-5 text-center"
        >
          <div className="w-14 h-14 mx-auto rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <Lock size={24} />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold">{t('twoFactorVerifyTitle')}</h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {t('twoFactorVerifySub')} <span className="font-medium text-[var(--text-primary)]">{challenge.email}</span>
            </p>
          </div>

          {err && (
            <div className="p-3 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium">{err}</div>
          )}

          {useRecovery ? (
            <input
              autoFocus
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX"
              className="w-full h-11 px-4 text-center font-mono text-base tracking-widest rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] outline-none focus:border-[var(--accent)]"
            />
          ) : (
            <OTPInput6 value={otpCode} onChange={setOtpCode} disabled={loading} />
          )}

          <label className="inline-flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={trustDevice}
              onChange={(e) => setTrustDevice(e.target.checked)}
              className="accent-[var(--accent)] w-4 h-4"
            />
            <span>{t('trustBrowser')}</span>
          </label>

          <button
            disabled={loading || (!useRecovery && otpCode.length < 6)}
            className="w-full h-10 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {loading ? '…' : t('verifySignIn')}
          </button>

          <div className="space-y-2 pt-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setUseRecovery((v) => !v)
                setOtpCode('')
                setErr('')
              }}
              className="block mx-auto font-medium text-[var(--accent)] hover:underline"
            >
              {useRecovery ? t('useAuthenticatorCode') : t('useRecoveryCode')}
            </button>
            <button
              type="button"
              onClick={() => {
                setChallenge(null)
                setErr('')
              }}
              className="inline-flex items-center gap-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft size={12} /> {t('backToLogin')}
            </button>
          </div>
        </form>
      </div>
    )
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-canvas)]">
      {/* Left form column */}
      <div className="flex flex-col justify-center items-center p-8 relative">
        <div className="absolute top-6 right-6">
          <LangSwitcher />
        </div>
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center">
              <Layers size={18} />
            </div>
            <span className="font-semibold text-lg">ShareItUp</span>
          </div>
          <div>
            <h1 className="text-2xl font-semibold">{mode === 'login' ? t('signIn') : t('signUp')}</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">{t('appTagline')}</p>
          </div>
          {err && (
            <div className="p-3 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-sm">{err}</div>
          )}
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">{t('username')}</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-tertiary)] select-none">@</span>
                <input
                  required
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/^@+/, ''))}
                  placeholder={mode === 'signup' ? 'ferdavs' : t('usernameOrEmailPlaceholder')}
                  className="w-full h-10 pl-7 pr-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm outline-none focus:border-[var(--accent)]"
                />
              </div>
              {mode === 'signup' && (
                <p className="text-[11px] text-[var(--text-tertiary)] mt-1">{t('usernameHint')}</p>
              )}
            </div>
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">{t('fullName')} {t('optionalLabel')}</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ferdavs"
                  className="w-full h-10 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">{t('password')}</label>
              <input
                required
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              disabled={loading}
              className="w-full h-10 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors disabled:opacity-60"
            >
              {loading ? '…' : mode === 'login' ? t('signIn') : t('signUp')}
            </button>
          </form>
          <p className="text-center text-xs text-[var(--text-secondary)]">
            {mode === 'login' ? t('noAccount') : t('haveAccount')}{' '}
            <button
              onClick={() => {
                setMode(mode === 'login' ? 'signup' : 'login')
                setErr('')
              }}
              className="font-medium text-[var(--accent)] hover:underline"
            >
              {mode === 'login' ? t('signUp') : t('signIn')}
            </button>
          </p>
        </div>
      </div>

      {/* Right brand preview panel */}
      <div className="hidden lg:flex flex-col justify-center p-16 bg-[var(--bg-sidebar)] border-l border-[var(--border-default)]">
        <div className="max-w-md space-y-6">
          <h2 className="text-3xl font-bold leading-tight">{t('appTagline')}</h2>
          <p className="text-base text-[var(--text-secondary)] leading-relaxed">{t('appSub')}</p>
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div>
              <div className="font-semibold text-sm">Go Concurrency Deep Dive</div>
              <div className="text-xs text-[var(--text-tertiary)]">Study together · 5 participants · APS scheduled</div>
            </div>
            {[
              ['Aziza K.', 86, 'var(--success)'],
              ['Ferdavs A.', 64, 'var(--accent)'],
              ['Malik S.', 52, 'var(--accent)'],
              ['Dilnoza R.', 30, 'var(--warning)'],
            ].map(([n, pct, col]) => (
              <div key={n as string} className="flex items-center gap-3">
                <Avatar name={n as string} size={26} />
                <span className="text-sm w-28 truncate">{n as string}</span>
                <div className="flex-1">
                  <ProgressBar percent={pct as number} color={col as string} />
                </div>
                <span className="text-xs font-medium text-[var(--text-secondary)] w-9 text-right">{pct as number}%</span>
              </div>
            ))}
            <div className="pt-3 border-t border-[var(--border-default)] flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <History size={14} className="text-[var(--text-tertiary)]" />
              <span>Aziza moved “Select &amp; timeouts” 40% → 100% · 2m ago</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
