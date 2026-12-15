import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { useAuth } from '@/contexts/AuthContext'
import { CATALOG_LEVELS, type LessonCatalogPage } from '@/pages/lesson/lessonCatalog'
import { syncLegacyLessonTranslations } from '@/pages/lesson/lessonTranslationProgress'
import type { JLPTLevel } from '@/types/api'
import styles from './TodayStudyCard.module.css'

type Lessons = LessonCatalogPage['items']

export function isReadingTask(path: string) {
  return path.split(/[?#]/, 1)[0] === '/lesson'
}

export function readingSummary(items: Lessons, level: JLPTLevel) {
  const sameLevel = items.filter(item => item.jlpt_level === level)
  const unread = sameLevel.filter(item => !item.completed)
  return { total: sameLevel.length, read: sameLevel.length - unread.length, unread }
}

export function rankUnread(items: Lessons, minutes: number) {
  // A rough intensive-reading budget, used only for ordering. Display actual length.
  const target = Math.min(600, minutes * 35)
  const distance = (chars: number) => chars > 0 ? Math.abs(chars - target) : Infinity
  return [...items].sort((a, b) => distance(a.char_count) - distance(b.char_count) || a.id - b.id)
}

async function loadReading(userID: number, level: JLPTLevel, signal: AbortSignal) {
  await syncLegacyLessonTranslations(userID, signal)
  const items: Lessons = []
  // The catalog is paginated even for a single level. Never infer progress
  // from just the first page or from the account's mastery statistics.
  for (let page = 1; ; page++) {
    const data = await apiFetch<LessonCatalogPage>('GET', `/api/v1/lessons/catalog?level=${level}&size=100&page=${page}`, undefined, signal)
    items.push(...data.items)
    if (page * data.size >= data.total) return readingSummary(items, level)
    if (!data.items.length || data.size <= 0) throw new Error('Incomplete lesson catalog')
  }
}

export interface DailyReading extends ReturnType<typeof readingSummary> {
  level: JLPTLevel
  status: 'loading' | 'error' | 'ready'
  retry: () => void
  offsets: Record<string, number>
  swap: (key: string) => void
}

export function useDailyReading(enabled = true): DailyReading {
  const { user } = useAuth()
  const userID = user?.id
  const level = user?.jlpt_levels?.find(item => CATALOG_LEVELS.includes(item)) ?? 'N5'
  const [revision, setRevision] = useState(0)
  const [offsets, setOffsets] = useState<Record<string, number>>({})
  const [result, setResult] = useState<{ key: string; data?: ReturnType<typeof readingSummary> }>()
  const key = `${userID}:${level}:${revision}`
  useEffect(() => {
    if (!enabled || userID === undefined) return
    const controller = new AbortController()
    loadReading(userID, level, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({ key, data }) })
      .catch(error => {
        if (controller.signal.aborted) return
        console.error('[daily-reading] failed to load catalog', error)
        setResult({ key })
      })
    return () => controller.abort()
  }, [enabled, key, userID, level])

  const current = result?.key === key ? result : undefined
  return {
    level, status: !current ? 'loading' : current.data ? 'ready' : 'error',
    ...(current?.data ?? { total: 0, read: 0, unread: [] }),
    retry: () => setRevision(value => value + 1),
    offsets, swap: id => setOffsets(old => ({ ...old, [id]: (old[id] ?? 0) + 1 })),
  }
}

interface ReadingProps {
  reading: DailyReading
  taskKey: string
  minutes: number
  summaryOnly?: boolean
}

export function ReadingAction({ reading, taskKey, minutes, summaryOnly }: ReadingProps) {
  const { t } = useTranslation()
  const { level, status, unread, total, offsets } = reading
  const lessons = status === 'ready' ? rankUnread(unread, minutes) : []
  const pick = lessons.length ? lessons[(offsets[taskKey] ?? 0) % lessons.length] : undefined
  const filters = `level=${level}&status=incomplete`
  const length = pick && pick.char_count > 0 ? ` · ${t('lesson.chars', { count: pick.char_count })}` : ''
  if (summaryOnly) return pick ? <p>
    <Link lang="ja" to={`/lesson/${pick.id}`} state={{ lessonListSearch: filters }}>{pick.title}</Link>
    {' · '}{level}{length}
  </p> : null
  return <div className={styles.reading}>
    <div aria-live="polite">
      {pick ? <>
        <strong lang="ja">{pick.title}</strong>
        <span>{level}{length} · {t('lesson.catalog.incomplete')}</span>
      </> : status === 'loading' ? t('home.reading.loading', { level })
        : status === 'error' ? t('home.reading.error')
        : t(total ? 'home.reading.complete' : 'home.reading.empty', { level })}
    </div>
    <div className={styles.readingLinks}>
      {pick && <Link className={styles.read} to={`/lesson/${pick.id}`} state={{ lessonListSearch: filters }}>{t('home.reading.start')}</Link>}
      {lessons.length > 1 && <button type="button" onClick={() => reading.swap(taskKey)}>{t('home.reading.swap')}</button>}
      {status === 'error' && <button type="button" onClick={reading.retry}>{t('lesson.annotations.retry')}</button>}
      {pick && <Link to={`/lesson?${filters}`}>{t('home.reading.choose')}</Link>}
      {!pick && total > 0 && status === 'ready' && <Link to={`/lesson?level=${level}`}>{t('home.reading.reread')}</Link>}
      <Link to="/lesson">{t('home.reading.all')}</Link>
    </div>
  </div>
}
