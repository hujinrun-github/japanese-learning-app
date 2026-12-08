import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getMonthlyCheckIns, type MonthlyCheckIns } from '@/api/checkins'
import type { TodayStudyPlan } from '@/api/studyplan'
import { calendarDates, shiftMonth } from './calendarMonth'
import styles from './HomePage.module.css'

interface ViewProps {
  month: string
  data: MonthlyCheckIns | null
  loading: boolean
  error: boolean
  onMonthChange: (month: string) => void
  onRetry: () => void
}

export function CheckInCalendarView({ month, data, loading, error, onMonthChange, onRetry }: ViewProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  const monthLabel = month ? new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`)) : ''
  const currentMonth = data?.today.slice(0, 7) ?? ''
  const records = new Map(data?.days.map(day => [day.date, day]))
  const dates = month ? calendarDates(month) : []
  const ready = !loading && !error && data !== null

  return <section className={styles.sideCard} aria-label={t('home.calendar.title')}>
    <div className={styles.sideHeader}>
      <h2>{t('home.calendar.title')}</h2>
    </div>
    <div className={styles.calendarToolbar}>
      <button type="button" className={styles.calendarButton} disabled={!month || month === '0001-01'} aria-label={t('home.calendar.previous')} onClick={() => onMonthChange(shiftMonth(month, -1))}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <strong className={styles.calendarMonth} aria-live="polite">{monthLabel || t('home.calendar.loading')}</strong>
      <button type="button" className={styles.calendarButton} disabled={!currentMonth || month >= currentMonth} aria-label={t('home.calendar.next')} onClick={() => onMonthChange(shiftMonth(month, 1))}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
      </button>
      <button type="button" className={styles.calendarCurrent} disabled={!month || month === currentMonth} onClick={() => onMonthChange('')}>{t('home.calendar.current')}</button>
    </div>
    {ready ? <>
      <div className={styles.calendarWeekdays} aria-hidden="true">
        {Array.from({ length: 7 }, (_, day) => <span key={day}>{new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 5, day + 1)))}</span>)}
      </div>
      <div className={styles.calendarGrid} role="list" aria-label={monthLabel}>
        {dates.map((date, index) => {
          if (!date) return <span key={`blank-${index}`} aria-hidden="true" />
          const checked = records.get(date)?.checked_in ?? false
          const isToday = date === data.today
          const future = date > data.today
          const status = t(`home.calendar.${checked ? 'checked' : future ? 'future' : 'unchecked'}`)
          const label = `${date}：${status}`
          return <time key={date} role="listitem" dateTime={date} aria-current={isToday ? 'date' : undefined} aria-label={label} title={label} className={[styles.calendarDay, checked ? styles.checkedDay : '', isToday ? styles.calendarToday : '', future ? styles.calendarFuture : ''].filter(Boolean).join(' ')}>
            {Number(date.slice(-2))}
            {checked && <svg className={styles.calendarCheck} width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m3 8 3 3 7-7" /></svg>}
          </time>
        })}
      </div>
      <p className={styles.calendarNote}>{t('home.calendar.monthTotal', { count: data.checked_in_days })}</p>
      <div className={styles.calendarLegend}>
        <span><i className={styles.calendarLegendChecked} />{t('home.calendar.checked')}</span>
        <span><i className={styles.calendarLegendToday} />{t('home.calendar.today')}</span>
      </div>
    </> : <div className={styles.calendarStatus}>
      {error ? <><p role="alert">{t('home.calendar.error')}</p><button type="button" className={styles.calendarCurrent} onClick={onRetry}>{t('home.calendar.retry')}</button></> : <p role="status">{t('home.calendar.loading')}</p>}
    </div>}
  </section>
}

export function CheckInCalendar({ refreshKey }: { refreshKey: TodayStudyPlan | null }) {
  const [month, setMonth] = useState('')
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ month: string; refreshKey: TodayStudyPlan | null; revision: number; data: MonthlyCheckIns } | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    getMonthlyCheckIns(month, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({ month, refreshKey, revision, data }) })
      .catch(err => {
        if (controller.signal.aborted) return
        console.error('[home] failed to load check-ins', err)
        setError(true)
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [month, refreshKey, revision])

  const matches = result?.month === month && result.refreshKey === refreshKey && result.revision === revision
  const data = matches ? result.data : null
  const displayedMonth = month || result?.data.today.slice(0, 7) || ''
  return <CheckInCalendarView month={displayedMonth} data={data} loading={loading || (!matches && !error)} error={error} onMonthChange={setMonth} onRetry={() => setRevision(value => value + 1)} />
}
