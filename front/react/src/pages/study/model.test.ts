import { it, expect } from 'vitest'
import { summarize, groups, span, primary } from './model'

it('separates first answers, early practice, self report and retries', () => {
  const rows = [
    { Formal: true, Result: '独立' },
    { Formal: true, Result: '辅助' },
    { Formal: true, Result: '错误' },
    { Self: true },
    { First: false },
    { Early: true },
  ]
  expect(summarize(rows)).toMatchObject({ independent: 1, total: 3, self: 1 })
})
it('keeps the silent route playable without dictation or listening', () => {
  expect(groups(true)[1]).not.toContain('v21')
  expect(groups(true)[1]).not.toContain('v40')
  expect(groups(false)[1]).toContain('v21')
})
it('addresses the second sentence in milliseconds', () => {
  expect(span('l01', { '11': [54316, 3745] })).toEqual(['media', 54316, 3745])
})

it.each([
  [true, true, true, true, 'resume'],
  [false, true, true, true, 'legacy'],
  [false, false, true, true, 'review'],
  [false, false, true, false, 'legacy'],
  [false, false, false, true, 'review'],
  [false, false, false, false, 'new'],
] as const)('orders the daily and scheduled tasks', (running, legacyStarted, legacy, due, result) => {
  expect(primary(running, legacyStarted, legacy, due)).toBe(result)
})
