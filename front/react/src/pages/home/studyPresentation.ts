import type { TFunction } from 'i18next'
import type { TodayStudyPlan } from '@/api/studyplan'
import { nextStudyTask } from '@/pages/studyplan/practiceTask'

type Mode = 'legacy' | 'loading' | 'error' | 'unknown' | 'before_start' | 'ended' | 'rest_day' | 'study_day'
interface Presentation {
  primaryTask?: ReturnType<typeof nextStudyTask>
  mode: Mode
  useLegacyGoals: boolean
  goal: string | null
  heading: string | null
  description: string | null
  mapMessage: string | null
}

export function homeStudyPresentation(plan: TodayStudyPlan | null, loading: boolean, error: string, t: TFunction): Presentation {
  let mode: Mode = 'unknown'
  if (loading) mode = 'loading'
  else if (error) mode = 'error'
  else if (plan) {
    if (plan.reason === 'before_start' || plan.reason === 'ended') mode = plan.reason
    else if (plan.rest_day || plan.reason === 'rest_day') mode = 'rest_day'
    else if (plan.reason === 'no_plan' || plan.reason === 'legacy') mode = 'legacy'
    else if (plan.reason === 'study_day') mode = 'study_day'
  }

  if (mode === 'legacy') return { mode, useLegacyGoals: true, goal: null, heading: null, description: null, mapMessage: null }
  if (mode === 'study_day' && plan) return {
    mode, useLegacyGoals: false, primaryTask: nextStudyTask(plan.slots),
    goal: t('home.schedule.minutes', { minutes: plan.total_minutes }),
    heading: t('home.schedule.heading'), description: plan.title, mapMessage: t('home.schedule.map'),
  }

  const paused = mode === 'before_start' || mode === 'ended' || mode === 'rest_day'
  return {
    mode, useLegacyGoals: false,
    goal: t(`home.schedule.${mode}State.goal`),
    heading: t(`home.schedule.${mode}State.heading`),
    description: t(`home.schedule.${mode}State.description`),
    mapMessage: t(paused ? 'home.schedule.paused' : 'home.schedule.map'),
  }
}
