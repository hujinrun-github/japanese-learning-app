import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher'
import styles from './AuthPage.module.css'

export function AuthPage({ title, children, scene }: { title: string; children: ReactNode; scene?: ReactNode }) {
  const { t } = useTranslation()

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        {scene ?? <div className={styles.landscape} aria-hidden="true" />}
        <div className={styles.content} id="account" tabIndex={-1}>
          <div className={styles.header}>
            <span className={styles.brand}>
              <span className="brand-mark" aria-hidden="true">あ</span>
              {t('common.appName')}
            </span>
            <LanguageSwitcher />
          </div>
          <h1 className={styles.title}>{title}</h1>
          {children}
        </div>
      </div>
    </main>
  )
}
