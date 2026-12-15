import { expect, it } from 'vitest'
import { authPath, safeReturnTo } from './returnTo'

it.each([
  '/lesson/13/shadowing?speed=0.75#sentence-2',
  '/words/review?level=N5&plan_slot=noon&plan_task=new',
  '/search?q=%E8%AA%AD%E3%82%80',
  '/notes?review=due', '/study-plan', '/#home-mini-reading',
])('preserves local route %s across login and registration', path => {
  for (const page of ['/login', '/register'] as const) {
    const url = new URL(authPath(page, path), 'https://local.invalid')
    expect(url.pathname).toBe(page)
    expect(safeReturnTo(url.searchParams.get('returnTo'))).toBe(path)
  }
})

it.each([null, '', 'https://elsewhere.invalid', '//example.com', '/\\example.com', '/%2Fexample.com',
  '/lesson/..//example.com', '/lesson/%2e%2e//example.com', '/lesson/1\n', 'javascript:alert(1)',
  '/login', '/register?returnTo=/login', '/api/v1/users/stats', '/forgot-password'])('refuses unsafe or public destinations %s', path => {
  expect(safeReturnTo(path)).toBe('/')
})
