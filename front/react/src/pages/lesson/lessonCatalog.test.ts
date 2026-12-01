import { describe, expect, it } from 'vitest'
import { catalogParams, getCatalogFilters } from './lessonCatalog'
import { getCompletedLessonIDs } from './lessonTranslationProgress'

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
  it('ignores legacy view markers and only includes completed practice for the current account', () => {
    const completed = JSON.stringify({ completed: true, submissions: {} })
    const values = new Map([
      ['lesson_read_7_2', '1'],
      ['lesson_translation_7_12', completed],
      ['lesson_translation_17_3', completed],
      ['lesson_translation_7_4', JSON.stringify({ completed: false, submissions: {} })],
      ['lesson_translation_7_5_extra', completed],
      ['lesson_translation_7_0', completed],
      ['lesson_translation_7_6', '{invalid'],
      ['lesson_translation_7_9007199254740993', completed],
    ])
    const keys = Array.from(values.keys())
    const storage = { length: keys.length, key: (index: number) => keys[index], getItem: (key: string) => values.get(key) ?? null }
    expect(getCompletedLessonIDs(storage, 7)).toEqual([12])
    expect(getCompletedLessonIDs(storage, 8)).toEqual([])
  })
})
