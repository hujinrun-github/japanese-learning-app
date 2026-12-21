import {useLocation} from 'react-router-dom'
import { authPath,safeReturnTo } from '@/router/returnTo'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { APIError,apiFetch } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { EyeIcon } from './EyeIcon'
import { AuthPage } from './AuthPage'
import styles from './AuthPage.module.css'

export function ResetPasswordPage() {
  const destination = safeReturnTo(new URLSearchParams(useLocation().search).get('returnTo'))
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const { t } = useTranslation()

  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  // If no token in URL, redirect to forgot-password
  if (!token) return <Navigate to={authPath('/forgot-password',destination)} state={{missingReset:true}} replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (newPassword !== confirm) {
      setError(t('auth.reset.passwordMismatch'))
      return
    }
    setLoading(true)
    try {
      await apiFetch('POST', '/api/v1/auth/reset-password', { token, new_password: newPassword })
      setSuccess(true)
    } catch (err) {
      setError(err instanceof APIError&&err.code==='ERR_TOKEN_INVALID'?t('auth.reset.expired'):t('auth.reset.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthPage title={t('auth.reset.title')}>
      {success ? (
        <div className={styles.successBox} role="status">
          {t('auth.reset.success')}
          <br />
          <Link to={authPath('/login',destination)}>{t('auth.reset.loginLink')}</Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={styles.form}>
          {error && <div className={styles.errorBox} role="alert">{error} <Link to={authPath('/forgot-password',destination)}>{t('auth.forgot.title')}</Link></div>}

          <div className={styles.field}>
            <label htmlFor="new-password" className={styles.label}>{t('auth.reset.newPassword')}</label>
            <div className={styles.passwordWrapper}>
              <input
                id="new-password"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                required
                minLength={8}
                autoComplete="new-password"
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

          <div className={styles.field}>
            <label htmlFor="confirm-password" className={styles.label}>{t('auth.reset.confirmPassword')}</label>
            <div className={styles.passwordWrapper}>
              <input
                id="confirm-password"
                type={showConfirm ? 'text' : 'password'}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="••••••••"
                required
                autoComplete="new-password"
              />
              <button
                type="button"
                className={styles.eyeButton}
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? t('password.hide') : t('password.show')}
              >
                <EyeIcon visible={showConfirm} />
              </button>
            </div>
          </div>

          <Button type="submit" size="lg" loading={loading} className={styles.submitBtn}>
            {t('auth.reset.submit')}
          </Button>
        </form>
      )}

      <p className={styles.footer}>
        <Link to={authPath('/login',destination)}>{t('auth.reset.backToLogin')}</Link>
      </p>
    </AuthPage>
  )
}
