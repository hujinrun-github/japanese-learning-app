import { apiFetch } from './client'
import type { DailyGoals, User, UserStats } from '../types/api'

export function signIn(email: string, password: string) {
  return apiFetch<{ token: string; user: User }>('POST', '/api/v1/auth/login', { email, password })
}

export async function updateProfile(name: string, email: string, jlptLevels: string[]): Promise<User> {
  return apiFetch<User>('PUT', '/api/v1/users/me/profile', { name, email, jlpt_levels: jlptLevels })
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiFetch<void>('PUT', '/api/v1/users/me/password', { current_password: currentPassword, new_password: newPassword })
}

export async function getStats(): Promise<UserStats> {
  return apiFetch<UserStats>('GET', '/api/v1/users/stats')
}

export async function updateDailyGoals(goals: DailyGoals): Promise<void> {
  return apiFetch<void>('PUT', '/api/v1/users/me/daily-goals', goals)
}
