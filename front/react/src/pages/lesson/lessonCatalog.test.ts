import { describe, expect, it } from 'vitest'
import { catalogParams, getCatalogFilters, getCompletedLessonIDs } from './lessonCatalog'

describe('lesson list URL', () => {
  it.each([
    ['', { level: '', status: '', q: '', page: 1 }, ''],
    ['level=N2&q=+お互いさま+&page=3', { level: 'N2', status: '', q: 'お互いさま', page: 3 }, 'level=N2&q=%E3%81%8A%E4%BA%92%E3%81%84%E3%81%95%E3%81%BE&page=3'],
    ['level=N9&page=-1', { level: '', status: '', q: '', page: 1 }, ''],
    ['level=N5&status=completed&q=朝&page=2', { level: 'N5', status: 'completed', q: '朝', page: 2 }, 'level=N5&status=completed&q=%E6%9C%9D&page=2'],
    ['status=incomplete', { level: '', status: 'incomplete', q: '', page: 1 }, 'status=incomplete'],
    ['status=invalid', { level: '', status: '', q: '', page: 1 }, ''],
    ['level=N1&page=1.5', { level: 'N1', status: '', q: '', page: 1 }, 'level=N1'],
  ] as const)('normalizes %s', (raw, expected, canonical) => {
    const filters = getCatalogFilters(new URLSearchParams(raw))
    expect(filters).toEqual(expected)
    expect(catalogParams(filters).toString()).toBe(canonical)
  })
})

describe('lesson completion markers', () => {
  it('uses existing read markers for the current account only', () => {
    const values = new Map([
      ['lesson_read_7_2', '1'],
      ['lesson_read_7_12', '1'],
      ['lesson_read_17_3', '1'],
      ['lesson_read_7_4', '0'],
      ['lesson_read_7_5_extra', '1'],
      ['lesson_read_7_0', '1'],
      ['lesson_read_7_9007199254740993', '1'],
    ])
    const keys = Array.from(values.keys())
    const storage = { length: keys.length, key: (index: number) => keys[index], getItem: (key: string) => values.get(key) ?? null }
    expect(getCompletedLessonIDs(storage, 7)).toEqual([2, 12])
    expect(getCompletedLessonIDs(storage, 8)).toEqual([])
  })
})
