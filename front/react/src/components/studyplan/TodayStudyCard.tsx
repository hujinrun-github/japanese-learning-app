import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { TodayStudyPlan } from '@/api/studyplan'
import { resolveStudyTaskPath, slotEndTime } from '@/pages/studyplan/n2Plan'
import { isAutomaticPracticeCheckIn, type nextStudyTask, practiceTaskLink, practiceTaskProgress } from '@/pages/studyplan/practiceTask'
import { isReadingTask, ReadingAction, type DailyReading } from './dailyReading'
import { ReviewSummary } from './ReviewSummary'
import styles from './TodayStudyCard.module.css'

interface Props {
  hideEmptyReview?:boolean
  reading?: DailyReading
  primaryTask?: ReturnType<typeof nextStudyTask>
  plan: TodayStudyPlan | null
  loading: boolean
  error: string
  pendingTask: string | null
  onToggle: (slotID: string, taskID: string, completed: boolean) => void
  onRetry?: () => void
}

export function TodayStudyCard({ hideEmptyReview,reading, primaryTask, plan, loading, error, pendingTask, onToggle, onRetry }: Props) {
  const { t } = useTranslation()
  const minutes = (value: number) => t('home.schedule.minutes', { minutes: value })
  const tasks = plan?.slots.flatMap(slot => slot.tasks) ?? []
  const completed = tasks.filter(task => task.completed).length
  const rest = plan?.rest_day || plan?.reason === 'rest_day'
  return <section className={styles.card} aria-label={t(hideEmptyReview?'coast.personalPlan':'home.schedule.title')}>
    <div className={styles.header}>
      <div><h2>{t(hideEmptyReview?'coast.personalPlan':'home.schedule.title')}</h2>{plan?.has_plan && <p>{rest&&plan.title?plan.title+' · ':''}{plan.date} · {plan.timezone}</p>}</div>
      <Link to="/study-plan" className={styles.manage}>{t('home.editPlan')}</Link>
    </div>
    {loading ? <p className={styles.message} role="status">{t('home.schedule.loading')}</p> : <>
      {error && <div className={styles.error} role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry}>{t('home.schedule.retry')}</button>}</div>}
      {!error || plan ? <>
        {!plan?.has_plan ? <p className={styles.message}>{t('home.schedule.noPlan')}<Link to="/study-plan">{t('home.schedule.create')}</Link></p>
          : plan.reason === 'before_start' ? <p className={styles.message}>{t('home.schedule.before')}</p>
          : plan.reason === 'ended' ? <p className={styles.message}>{t('home.schedule.ended')}</p>
          : rest ? <div className={styles.rest}><strong>{t('home.schedule.rest')}</strong><p>{t('home.schedule.restHint')}</p></div>
          : plan.reason === 'legacy' ? <p className={styles.message}>{t('home.schedule.legacy')}</p>
          : <>
            <div className={styles.summary}><strong>{plan.title}</strong><span>{minutes(plan.total_minutes)} · {t('home.tasksDone', { done: completed, total: tasks.length })}</span></div>
            <div className={styles.progress} role="progressbar" aria-label={t('home.schedule.progress')} aria-valuemin={0} aria-valuemax={tasks.length || 1} aria-valuenow={completed}><span style={{ width: `${tasks.length ? completed * 100 / tasks.length : 0}%` }} /></div>
            <div className={styles.slots}>{plan.slots.map(slot => <section key={slot.id} className={styles.slot}>
              <div className={styles.slotHeading}><h3>{slot.title}</h3><span>{slot.time}–{slotEndTime(slot.time, slot.duration_minutes)} · {minutes(slot.duration_minutes)}</span></div>
              <ul>{slot.tasks.map(task => {
                const automatic = isAutomaticPracticeCheckIn(task)
                const progress = practiceTaskProgress(task)
                const path = practiceTaskLink({ ...task, path: resolveStudyTaskPath(task) }, slot.id)
                const description = progress ? task.description.replace(/(?:[，。,]\s*)?完成后在今日任务中打卡。?$/u, '').trim() : task.description
                const remaining = progress ? Math.max(0, progress.target - progress.completed) : 0
                const unit = t(progress?.kind === 'grammar' ? 'home.schedule.grammarUnit' : 'home.schedule.wordUnit')
                const review = progress?.kind === 'word_review'
                const action = task.completed ? t(review ? 'home.schedule.openReview' : 'home.schedule.openPractice')
                  : progress && progress.completed > 0 ? t(review ? 'home.schedule.resumeReview' : 'home.continueTask') : t('home.startTask')
                return <li key={task.id} className={task.completed ? styles.done : ''}>
                  <label className={`${styles.check}${automatic ? ` ${styles.automatic}` : ''}`}><input type="checkbox" aria-label={t('home.schedule.check', { slot: slot.title, title: task.title })} checked={task.completed} disabled={pendingTask !== null || automatic} onChange={event => onToggle(slot.id, task.id, event.target.checked)} /><span className={styles.srOnly}>{t(task.completed ? 'home.dailyPlan.status.done' : 'home.schedule.mark')}</span></label>
                  <div className={styles.task}>
                    <div className={styles.taskHeading}><strong>{task.title}</strong><span>{minutes(task.minutes)}</span></div>
                    {description && (!progress || description !== task.title) && <p>{description}</p>}
                    {progress && <p className={styles.wordProgress}>
                      {progress.level === 'all' ? t('word.queue.allLevels') : progress.level} · {t('home.todayProgress', { completed: progress.completed, goal: progress.target })} {unit} · {automatic ? t('word.queue.planAutoDone') : task.completed ? t('home.schedule.manual') : t('home.schedule.remaining', { remaining, unit })}
                    </p>}
                    {progress?.kind === 'word_review' && !task.completed && <p>
                      <ReviewSummary goal={progress.target} completed={progress.completed} due={progress.due_remaining} />
                    </p>}
                    {reading && isReadingTask(path) ? (
                      task.completed
                        ? <Link to={`/lesson?level=${reading.level}`}>{t('home.reading.reread')} →</Link>
                        : <ReadingAction reading={reading} taskKey={`${slot.id}/${task.id}`} minutes={task.minutes}
                            summaryOnly={primaryTask?.slotID === slot.id && primaryTask.task.id === task.id} />
                    ) : path.startsWith('https://') ? (
                      <a href={path} target="_blank" rel="noreferrer">{t('home.schedule.official')} ↗</a>
                    ) : primaryTask?.slotID===slot.id&&primaryTask.task.id===task.id?null:hideEmptyReview&&review&&!progress?.due_remaining?<span>暂时没有到期词</span>:<Link to={path}>{action} →</Link>}
                  </div>
                </li>
              })}</ul>
            </section>)}</div>
            <p className={styles.note} role="status">{t(pendingTask ? 'home.schedule.saving' : tasks.some(practiceTaskProgress) ? 'home.schedule.practiceNote' : 'home.schedule.manualNote')}</p>
          </>}
      </> : null}
    </>}
  </section>
}
