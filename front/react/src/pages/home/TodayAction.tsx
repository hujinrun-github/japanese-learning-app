import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TodayStudyPlan } from '@/api/studyplan'
import { isReadingTask, ReadingAction, type DailyReading } from '@/components/studyplan/dailyReading'
import { ReviewSummary } from '@/components/studyplan/ReviewSummary'
import { resolveStudyTaskPath } from '@/pages/studyplan/n2Plan'
import { dailyItemPath, practiceTaskLink, practiceTaskProgress } from '@/pages/studyplan/practiceTask'
import type { DailyPlan } from '@/types/api'
import { isPlanComplete, pickNextPlanItem } from './dailyPlan'
import type { homeStudyPresentation } from './studyPresentation'
import styles from './HomePage.module.css'

interface Props {
  scheduled: TodayStudyPlan | null
  daily: DailyPlan | null
  view: ReturnType<typeof homeStudyPresentation>
  reading: DailyReading
}

export function TodayAction({ scheduled, daily, view, reading }: Props) {
  const { t } = useTranslation()
  const slots = view.mode === 'study_day' ? scheduled?.slots ?? [] : []
  const tasks = slots.flatMap(slot => slot.tasks)
  const done = tasks.filter(task => task.completed).length
  const next = view.primaryTask
  const item = view.useLegacyGoals ? pickNextPlanItem(daily) : null
  const complete = view.useLegacyGoals ? isPlanComplete(daily) : tasks.length > 0 && done === tasks.length
  const progress = next && practiceTaskProgress(next.task)
  const words = progress?.kind === 'word_review' ? progress
    : item?.key === 'word' ? { completed: item.completed, target: item.goal, due_remaining: item.due_count } : null
  const path = next ? practiceTaskLink({ ...next.task, path: resolveStudyTaskPath(next.task) }, next.slotID)
    : item ? dailyItemPath(item) : null
  const action = t((progress?.completed ?? item?.completed ?? 0) > 0 ? 'home.continueTask' : 'home.startTask')
  const title = next?.task.title ?? (item ? t(`home.modules.${item.key}`)
    : complete ? t('home.dailyPlan.allDone') : view.heading ?? t('home.dailyPlan.title'))
  const percent = tasks.length ? done * 100 / tasks.length : view.useLegacyGoals ? daily?.percent : undefined

  return <div className={styles.primaryAction}>
    <div>
      <div className={styles.actionHeader}>
        <h2>{title}</h2>
        <Link to="/study-plan">{t('home.editPlan')}</Link>
      </div>
      {next && <p>{t('home.slotTime', { slot: next.slotTitle, minutes: next.task.minutes })}
        {' · '}{t('home.tasksDone', { done, total: tasks.length })}</p>}
      {!path && !complete && view.description && <p>{view.description}</p>}
      {words && <p>{t('home.wordTarget', { goal: words.target, done: words.completed })}<br />
        <ReviewSummary goal={words.target} completed={words.completed} due={words.due_remaining} /></p>}
      {percent !== undefined && <div className={styles.heroProgress} aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>}
      {next && path && isReadingTask(path) && <ReadingAction reading={reading}
        taskKey={`${next.slotID}/${next.task.id}`} minutes={next.task.minutes} />}
    </div>
    {path && !isReadingTask(path) && (path.startsWith('https://')
      ? <a href={path} target="_blank" rel="noreferrer" className={styles.primaryButton}>{action} ↗</a>
      : <Link to={path} className={styles.primaryButton}>{action} <span aria-hidden="true">→</span></Link>)}
  </div>
}
