import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import { apiFetch } from '@/api/client'
import type { JLPTLevel } from '@/types/api'
import { Button } from '@/components/ui/Button'
import { EyeIcon } from './EyeIcon'
import { applyLoginFailureFormState, type LoginFormState } from './loginFormState'
import { AuthPage } from './AuthPage'
import styles from './AuthPage.module.css'

interface LoginResponse {
  token: string
  user: {
    id: number
    name: string
    email: string
    jlpt_levels: JLPTLevel[]
    streak_days: number
    created_at: string
  }
}

export function LoginPage() {
  const { isAuthenticated, login } = useAuth()
  const { t } = useTranslation()
  const [form, setForm] = useState<LoginFormState>({ email: '', password: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const { email, password } = form

  if (isAuthenticated) return <Navigate to="/" replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await apiFetch<LoginResponse>('POST', '/api/v1/auth/login', { email, password })
      login(res.token, res.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.login.error'))
      setForm((current) => applyLoginFailureFormState(current))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthPage title={t('auth.login.title')}>
      <form onSubmit={handleSubmit} className={styles.form}>
        {error && <div className={styles.errorBox} role="alert">{error}</div>}

        <div className={styles.field}>
          <label htmlFor="email" className={styles.label}>{t('auth.login.email')}</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setForm((current) => ({ ...current, email: e.target.value }))}
            placeholder="example@mail.com"
            required
            autoComplete="email"
          />
        </div>

        <div className={styles.field}>
          <div className={styles.passwordLabel}>
            <label htmlFor="password" className={styles.label}>{t('auth.login.password')}</label>
            <Link to="/forgot-password">{t('auth.login.forgotPassword')}</Link>
          </div>
          <div className={styles.passwordWrapper}>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setForm((current) => ({ ...current, password: e.target.value }))}
              placeholder="••••••••"
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className={styles.eyeButton}
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t('password.hide') : t('password.show')}
            >
              <EyeIcon visible={showPassword} />
            </button>
          </div>
        </div>

        <Button type="submit" size="lg" loading={loading} className={styles.submitBtn}>
          {t('auth.login.submit')}
        </Button>
      </form>

      <p className={styles.footer}>
        {t('auth.login.noAccount')}{' '}
        <Link to="/register">{t('auth.login.registerLink')}</Link>
      </p>
    </AuthPage>
  )
}
