import {useLocation} from 'react-router-dom'
import { authPath,safeReturnTo } from '@/router/returnTo'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { AuthPage } from './AuthPage'
import styles from './AuthPage.module.css'

export function ForgotPasswordPage() {
  const missing=useLocation().state?.missingReset
  const destination = safeReturnTo(new URLSearchParams(useLocation().search).get('returnTo'))
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await apiFetch('POST', '/api/v1/auth/forgot-password', { email })
      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.forgot.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthPage title={t('auth.forgot.title')}>
      {missing&&!success&&<p role="alert" className={styles.errorBox}>{t('auth.reset.missing')}</p>}
      {success ? (
        <div className={styles.successBox} role="status">
          {t('auth.forgot.success')}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={styles.form}>
          {error && <div className={styles.errorBox} role="alert">{error}</div>}

          <p className={styles.hint}>
            {t('auth.forgot.hint')}
          </p>

          <div className={styles.field}>
            <label htmlFor="email" className={styles.label}>{t('auth.forgot.email')}</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@mail.com"
              required
              autoComplete="email"
            />
          </div>

          <Button type="submit" size="lg" loading={loading} className={styles.submitBtn}>
            {t('auth.forgot.submit')}
          </Button>
        </form>
      )}

      <p className={styles.footer}>
        <Link to={authPath('/login',destination)}>{t('auth.forgot.backToLogin')}</Link>
      </p>
    </AuthPage>
  )
}
