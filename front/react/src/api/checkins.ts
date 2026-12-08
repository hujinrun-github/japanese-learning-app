import { apiFetch } from './client'

export interface CheckInDay {
  date: string
  checked_in: boolean
  completed_count: number
}

export interface MonthlyCheckIns {
  month: string
  timezone: string
  today: string
  checked_in_days: number
  days: CheckInDay[]
}

export function getMonthlyCheckIns(month: string, signal?: AbortSignal) {
  const query = month ? `?month=${encodeURIComponent(month)}` : ''
  return apiFetch<MonthlyCheckIns>('GET', `/api/v1/study-plan/check-ins${query}`, undefined, signal)
}
