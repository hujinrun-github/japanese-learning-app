import { useTranslation } from 'react-i18next'
import { reviewRound } from '@/pages/studyplan/practiceTask'

export function ReviewSummary({ goal, completed, due }: { goal: number; completed: number; due: number }) {
  const { t } = useTranslation()
  const round = reviewRound(goal, completed, due)
  return <>{t(round ? 'home.reviewFirst' : 'home.reviewDue', { round, due })}</>
}
