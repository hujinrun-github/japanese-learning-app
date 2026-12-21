import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import { apiFetch } from '@/api/client'
import { useSourceAnchor } from '@/hooks/useSourceAnchor'
import { FavoriteButton } from '@/pages/favorites/FavoriteButton'
import { DictionaryButton } from '@/pages/search/ContextualSearch'
import { getMistakes } from '@/api/mistakes'
import { Badge } from '@/components/ui/Badge'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { Spinner } from '@/components/ui/Spinner'
import { useDailyReading } from '@/components/studyplan/dailyReading'
import { ReviewSummary } from '@/components/studyplan/ReviewSummary'
import { dailyItemPath, findPracticeTask, practiceTaskLink, practiceTaskProgress } from '@/pages/studyplan/practiceTask'
import { homeEnabled, useRecommendation, pickStudy } from '../study/entry'
import { TodayAction } from './TodayAction'
import { TodayStudyCard } from '@/components/studyplan/TodayStudyCard'
import { useTodayStudyPlan } from '@/components/studyplan/useTodayStudyPlan'
import type { DailyPlan, ModuleStat, Note, UserStats } from '@/types/api'
import { getDailyProgress, getMasteryProgress, hasDailyGoal, percent } from './progress'
import { DailyPlanCard } from './DailyPlanCard'
import { CheckInCalendar } from './CheckInCalendar'
import { homeStudyPresentation } from './studyPresentation'
import { REVIEW_ITEMS } from './reviewQueue'
import { loadWeakGrammarRecommendation, loadWeakWordRecommendation, type WeakGrammarRecommendation, type WeakWordRecommendation } from './weakness'
import styles from './HomePage.module.css'

const READING_DRILL_ID = 'home-mini-reading'

const MODULE_CONFIG = [
  { key: 'word', labelKey: 'home.modules.word', descKey: 'home.moduleDesc.word', icon: '📖', to: '/words/review?level=all', tone: 'blue' },
  { key: 'grammar', labelKey: 'home.modules.grammar', descKey: 'home.moduleDesc.grammar', icon: '📗', to: '/grammar', tone: 'green' },
  { key: 'lesson', labelKey: 'home.modules.lesson', descKey: 'home.moduleDesc.lesson', icon: '📚', to: '/lesson', tone: 'coral' },
  { key: 'speaking', labelKey: 'home.modules.speaking', descKey: 'home.moduleDesc.speaking', icon: '🎙', to: '/speaking', tone: 'violet' },
  { key: 'writing', labelKey: 'home.modules.writing', descKey: 'home.moduleDesc.writing', icon: '✍️', to: '/writing', tone: 'amber' },
  { key: 'translation', labelKey: 'home.modules.translation', descKey: 'home.moduleDesc.translation', icon: '文', to: '/translation', tone: 'teal' },
  { key: 'note', labelKey: 'home.modules.notes', descKey: 'home.moduleDesc.notes', icon: '📝', to: '/notes', tone: 'blue' },
] as const

const MASTERY_MODULES = MODULE_CONFIG.filter(mod => ['word', 'grammar', 'speaking', 'writing'].includes(mod.key))

const EMPTY_STATS: UserStats = {
  streak_days: 0,
  modules: {},
}

const EMPTY_MODULE_STAT: ModuleStat = {
  due_count: 0,
  mastered_count: 0,
  total_count: 0,
  today_completed: 0,
  daily_goal: 0,
}

function getModuleStat(stats: UserStats, key: string): ModuleStat {
  return stats.modules[key] ?? EMPTY_MODULE_STAT
}

export function HomePage() {
  const { user } = useAuth()
  const { hash } = useLocation()
  useSourceAnchor(hash === `#${READING_DRILL_ID}` ? READING_DRILL_ID : null, true)
  const { t } = useTranslation()
  const scheduled = useTodayStudyPlan()
  const studyView = homeStudyPresentation(scheduled.plan, scheduled.loading, scheduled.error, t)
  const reading = useDailyReading()
  const [stats, setStats] = useState<UserStats>(EMPTY_STATS)
  const [plan, setPlan] = useState<DailyPlan | null>(null)
  const studio = useRecommendation(homeEnabled)
  const scheduledTask = studyView.primaryTask?.task
  const legacy = studyView.useLegacyGoals && plan?.items
  const recommendation = pickStudy(
    studio,
    !!(scheduledTask && practiceTaskProgress(scheduledTask)?.completed) ||
      !!(legacy && legacy.some(item => item.status === 'in_progress')),
    !!scheduledTask || !!(legacy && legacy.some(item => item.completed < item.goal)),
  )
  const [showAnalysis, setShowAnalysis] = useState(false)
  const readingDrill = useRef<HTMLElement>(null)
  useEffect(() => {
    if (showAnalysis) readingDrill.current?.scrollIntoView({ block: 'nearest' })
  }, [showAnalysis])
  const [dueNotes, setDueNotes] = useState<number | null>(null)
  const [mistakeCount, setMistakeCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [weakGrammar, setWeakGrammar] = useState<WeakGrammarRecommendation | null>(null)
  const [weakGrammarStatus, setWeakGrammarStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [weakWord, setWeakWord] = useState<WeakWordRecommendation | null>(null)
  const [weakWordStatus, setWeakWordStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const jlptLevel = reading.level
  const primaryStats = MASTERY_MODULES.map(mod => getModuleStat(stats, mod.key))
  const totalGoal = plan?.total_goal ?? primaryStats.reduce((sum, item) => sum + item.daily_goal, 0)
  const totalCompleted = plan?.total_completed ?? primaryStats.reduce((sum, item) => sum + item.today_completed, 0)
  const totalMastered = primaryStats.reduce((sum, item) => sum + item.mastered_count, 0)
  const totalKnown = primaryStats.reduce((sum, item) => sum + item.total_count, 0)
  const masteryPercent = percent(totalMastered, totalKnown)
  const wordStat = getModuleStat(stats, 'word')
  const wordTask = studyView.mode === 'study_day'
    ? findPracticeTask(scheduled.plan, 'word_review', 'all', new URLSearchParams()) : undefined
  const allWords = wordTask?.progress.level === 'all' ? wordTask : undefined
  const dailyWord = plan?.items.find(item => item.key === 'word')
  const wordPath = allWords ? practiceTaskLink(allWords.task, allWords.slotID)
    : dailyWord ? dailyItemPath(dailyWord) : MODULE_CONFIG[0].to
  const readLabel = reading.status === 'loading' ? t('home.reading.loading', { level: jlptLevel })
    : reading.status === 'error' ? t('home.reading.error')
    : reading.total ? t('home.reading.read', { level: jlptLevel, read: reading.read, total: reading.total })
    : t('home.reading.empty', { level: jlptLevel })

  useEffect(() => {
    let cancelled = false
    Promise.all([
      apiFetch<UserStats>('GET', '/api/v1/users/stats'),
      apiFetch<DailyPlan>('GET', '/api/v1/daily-plan'),
    ])
      .then(([s, p]) => {
        if (cancelled) return
        setStats(s ?? EMPTY_STATS)
        setPlan(p ?? null)
      })
      .catch(error => console.error('[home] failed to load dashboard', error))
      .finally(() => { if (!cancelled) setLoading(false) })

    apiFetch<Note[]>('GET', '/api/v1/notes/review-queue')
      .then(notes => { if (!cancelled) setDueNotes(notes?.length ?? 0) })
      .catch(err => console.error('[home] failed to load due notes', err))

    // A failed mistake count must not hide the rest of the dashboard.
    getMistakes({ status: 'unmastered', page: 1, size: 1 })
      .then(m => { if (!cancelled) setMistakeCount(m?.total ?? 0) })
      .catch(err => { console.error('[home] failed to load mistake count', err) })

    loadWeakGrammarRecommendation()
      .then(recommendation => {
        if (cancelled) return
        setWeakGrammar(recommendation)
        setWeakGrammarStatus('ready')
      })
      .catch(err => {
        if (cancelled) return
        console.error('[home] failed to load weak grammar', err)
        setWeakGrammarStatus('error')
      })

    loadWeakWordRecommendation()
      .then(recommendation => {
        if (cancelled) return
        setWeakWord(recommendation)
        setWeakWordStatus('ready')
      })
      .catch(err => {
        if (cancelled) return
        console.error('[home] failed to load weak word', err)
        setWeakWordStatus('error')
      })

    return () => { cancelled = true }
  }, [])

  return (
    <div className={styles.page}>
      <section className={styles.dashboard}>
        <div className={styles.mainColumn}>
          <section className={styles.hero} data-coast={homeEnabled}>
            <div className={styles.heroIntro}>
              {homeEnabled && <Link to="/study?view=today">今日练习 · 读听与回顾</Link>}
              <h1 className={styles.heroName}>{t('home.welcomeName', { name: user?.name ?? t('home.guest') })}</h1>
              <p className={styles.heroSub}>{t('home.heroSub')}</p>
            </div>

            <div className={styles.statStrip}>
              <div className={styles.statTile}>
                <span className={styles.statLabel}>{t('home.currentLevel')}</span>
                <strong><Badge level={jlptLevel} size="md" /></strong>
              </div>
              <div className={styles.statTile}>
                <span className={styles.statLabel}>{t('home.studyStreak')}</span>
                <strong>{t('home.streakDays', { count: stats.streak_days })}</strong>
              </div>
              <div className={styles.statTile}>
                <span className={styles.statLabel}>{t('home.todayGoal')}</span>
                <strong>{studyView.goal ?? t('home.wordsCount', { count: totalGoal || wordStat.daily_goal || 0 })}</strong>
              </div>
            </div>

            {recommendation ? (
              <div className={styles.primaryAction}>
                <div>
                  <h2>{recommendation.title}</h2>
                  <p>{recommendation.reason} · {recommendation.minutes} 分钟</p>
                  <Link to="/study?view=today">今日清单与计划</Link>
                </div>
                <Link className={styles.primaryButton} to={recommendation.link}>开始练习</Link>
              </div>
            ) : (
              <TodayAction scheduled={scheduled.plan} daily={plan} view={studyView} reading={reading} />
            )}
          </section>

          {studyView.useLegacyGoals ? <DailyPlanCard plan={plan} loading={loading} /> : (
            <TodayStudyCard reading={reading} primaryTask={recommendation ? undefined : studyView.primaryTask} plan={scheduled.plan}
              loading={scheduled.loading} error={scheduled.error} pendingTask={scheduled.pendingTask}
              onToggle={scheduled.toggle} onRetry={scheduled.reload} />
          )}

          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2>{t('home.learningMap')}</h2>
              <span>{studyView.mapMessage ?? t('home.todayProgress', { completed: totalCompleted, goal: totalGoal })}</span>
            </div>
            {loading ? (
              <div className={styles.loading}>
                <Spinner size="md" />
              </div>
            ) : (
              <div className={styles.moduleGrid}>
                {MODULE_CONFIG.map(mod => {
                  const s = getModuleStat(stats, mod.key)
                  const lesson = mod.key === 'lesson'
                  const daily = studyView.useLegacyGoals && hasDailyGoal(s)
                  const progress = lesson ? percent(reading.read, reading.total)
                    : daily ? getDailyProgress(s) : getMasteryProgress(s)
                  const label = lesson ? readLabel
                    : daily ? t('home.todayProgress', { completed: s.today_completed, goal: s.daily_goal })
                    : s.total_count ? t('home.mastered', { mastered: s.mastered_count, total: s.total_count })
                    : mod.key === 'note' && dueNotes !== null ? t('home.reviewQueue.noteDetail', { count: dueNotes }) : t('home.noStats')
                  const secondaryMeta = lesson ? '' : s.due_count > 0
                    ? t('home.dueShort', { count: s.due_count }) : s.total_count ? `${progress}%` : ''
                  return (
                    <Link key={mod.key} to={lesson ? `/lesson?level=${jlptLevel}` : mod.key === 'word' ? wordPath : mod.to} className={`${styles.moduleCard} ${styles[mod.tone]}`}>
                      <span className={styles.moduleIcon}>{mod.icon}</span>
                      <div className={styles.moduleContent}>
                        <strong>{t(mod.labelKey)}</strong>
                        <span>{t(mod.descKey)}</span>
                      </div>
                      <div className={styles.moduleMeta}>
                        <strong>{label}</strong>
                        {secondaryMeta ? <span>{secondaryMeta}</span> : null}
                      </div>
                      <div
                        className={styles.moduleProgress}
                        aria-label={label}
                      >
                        <span style={{ width: `${progress}%` }} />
                      </div>
                    </Link>
                  )
                })}
              </div>
            )}
          </section>

          <section ref={readingDrill} id={READING_DRILL_ID} tabIndex={-1} className={styles.practicePanel}>
            <div>
              <div className={styles.sectionHeader}>
                <h2>{t('home.readingDrill')}</h2>
                <Badge level={jlptLevel} size="sm" />
              </div>
              <p className={styles.japaneseLine} lang="ja" data-dictionary-text>
                この<ruby>本<rt>ほん</rt></ruby>はとてもおもしろくて、
                <ruby>一日<rt>いちにち</rt></ruby>で
                <ruby>全部<rt>ぜんぶ</rt></ruby>
                <ruby>読み<rt>よみ</rt></ruby>
                <ruby>終えました<rt>おえました</rt></ruby>。
              </p>
              <p className={styles.translation}>{t('home.readingTranslation')}</p>
              <div id="reading-analysis" className={styles.analysis} hidden={!showAnalysis}>
                <p><strong lang="ja">おもしろくて</strong> {t('home.interesting')}</p>
                <p><strong lang="ja">一日で</strong> {t('home.inOneDay')}</p>
                <p><strong lang="ja">読み終えました</strong> {t('home.finishedReading')}</p>
              </div>
            </div>
            <div className={styles.practiceActions}>
              <DictionaryButton text="この本はとてもおもしろくて、一日で全部読み終えました。" />
              <FavoriteButton target={{ kind: 'reading_sentence', key: READING_DRILL_ID }} />
              <button type="button" className={styles.secondaryButton} aria-expanded={showAnalysis}
                aria-controls="reading-analysis" onClick={() => setShowAnalysis(value => !value)}>
                {t(showAnalysis ? 'home.hideAnalysis' : 'home.showAnalysis')}
              </button>
              <Link to="/notes/new" className={styles.secondaryButton}>{t('home.addToNotes')}</Link>
            </div>
          </section>

          <section className={styles.tipCard}>
            <span className={styles.tipIcon}>💡</span>
            <div>
              <h2>{t('home.tips')}</h2>
              <p>{t('home.tipText')}</p>
            </div>
            <Link to="/study-plan" className={styles.tipLink}>{t('home.viewReviewPlan')} →</Link>
          </section>
        </div>

        <aside className={styles.sideColumn}>
          <section className={styles.sideCard}>
            <h2>{t('home.reviewQueue.title')}</h2>
            <div className={styles.queueList}>
              {REVIEW_ITEMS.map((item, index) => {
                const s = getModuleStat(stats, item.key)
                if (item.countFrom === 'notes' && !dueNotes) return null
                const count = item.countFrom === 'mistakes' ? mistakeCount : item.countFrom === 'notes' ? dueNotes ?? 0 : s.due_count
                return (
                  <Link key={item.key} to={item.key === 'word' ? wordPath : item.to} className={styles.queueItem}>
                    <span className={`${styles.queueIcon} ${styles[`queueTone${index}`]}`}>{item.icon}</span>
                    <span>
                      <strong>{t(item.labelKey)}</strong>
                      <small>{item.key === 'word' ? <ReviewSummary
                        goal={allWords?.progress.target ?? wordStat.daily_goal}
                        completed={allWords?.progress.completed ?? wordStat.today_completed}
                        due={allWords?.progress.due_remaining ?? wordStat.due_count} /> : t(item.detailKey, { count })}</small>
                    </span>
                    <em>{t('home.start')}</em>
                  </Link>
                )
              })}
            </div>
          </section>

          <section className={styles.sideCard}>
            <div className={styles.sideHeader}>
              <h2>{t('home.mastery')}</h2>
            </div>
            <div className={styles.progressSummary}>
              <div className={styles.ring} style={{ '--jlpt-angle': `${masteryPercent * 3.6}deg` } as CSSProperties}>
                <strong>{masteryPercent}%</strong>
                <span>{t('home.totalProgress')}</span>
              </div>
              <div className={styles.progressRows}>
                {MASTERY_MODULES.map(mod => {
                  const s = getModuleStat(stats, mod.key)
                  const value = s.total_count > 0 ? percent(s.mastered_count, s.total_count) : 0
                  return (
                    <div key={mod.key} className={styles.progressRow}>
                      <span>{t(mod.labelKey)}</span>
                      <ProgressBar value={value} ariaLabel={t(mod.labelKey)} />
                      <strong>{value}%</strong>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>

          <section className={styles.sideCard}>
            <div className={styles.sideHeader}>
              <h2>{t('home.weakness.title')}</h2>
              <span>{t('home.weakness.basedOn')}</span>
            </div>
            <div className={styles.weakList}>
              {weakWordStatus === 'loading' ? (
                <p className={styles.weakMessage} role="status">{t('home.weakness.wordLoading')}</p>
              ) : weakWordStatus === 'error' ? (
                <p className={styles.weakMessage} role="alert">{t('home.weakness.wordError')}</p>
              ) : weakWord ? (
                <Link to={weakWord.to} className={styles.weakItem}>
                  <span>{t('home.modules.word')}：{weakWord.name}</span>
                  <strong>{t('home.weakness.priority')}</strong>
                </Link>
              ) : (
                <p className={styles.weakMessage}>{t('home.weakness.wordEmpty')}</p>
              )}
              {weakGrammarStatus === 'loading' ? (
                <p className={styles.weakMessage} role="status">{t('home.weakness.grammarLoading')}</p>
              ) : weakGrammarStatus === 'error' ? (
                <p className={styles.weakMessage} role="alert">{t('home.weakness.grammarError')}</p>
              ) : weakGrammar ? (
                <Link to={weakGrammar.to} className={styles.weakItem}>
                  <span>{weakGrammar.name}</span>
                  <strong>{t('home.weakness.study')}</strong>
                </Link>
              ) : (
                <p className={styles.weakMessage}>{t('home.weakness.grammarEmpty')}</p>
              )}
            </div>
          </section>

          <CheckInCalendar refreshKey={scheduled.plan} />
        </aside>
      </section>
    </div>
  )
}
