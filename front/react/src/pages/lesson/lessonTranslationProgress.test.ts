import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getLessonTranslationState,
  readLegacyLessonTranslations,
  syncLegacyLessonTranslations,
  type LessonTranslationSubmission,
} from './lessonTranslationProgress'

describe('lesson translation completion', () => {
  const submission = (index: number, result: LessonTranslationSubmission['assessment']['result'] = 'equivalent'): LessonTranslationSubmission => ({
    sentence_index: index, answer: '译文', reference_translation: '译文', assessment: { result }, score: 100,
  })

  it.each([
    { name: 'no answers', indexes: [2, 5, 8], submissions: [], answered: 0, firstUnanswered: 0 },
    { name: 'earlier sentence skipped', indexes: [2, 5, 8], submissions: [submission(5), submission(8)], answered: 2, firstUnanswered: 0 },
    { name: 'self review counts as submitted', indexes: [2, 5, 8], submissions: [submission(2), submission(5, 'unrecognized'), submission(8)], answered: 3, firstUnanswered: -1 },
    { name: 'unavailable reference stays unanswered', indexes: [2, 5], submissions: [submission(2), submission(5, 'no_reference')], answered: 1, firstUnanswered: 1 },
    { name: 'duplicates and stale indexes do not inflate progress', indexes: [2, 5], submissions: [submission(2), submission(2), submission(8)], answered: 1, firstUnanswered: 1 },
    { name: 'no eligible questions', indexes: [], submissions: [submission(2)], answered: 0, firstUnanswered: -1 },
  ])('$name', ({ indexes, submissions, answered, firstUnanswered }) => {
    expect(getLessonTranslationState(indexes, submissions)).toEqual({ answered, firstUnanswered })
  })
})

function browserStorage() {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

const legacyKey = 'lesson_translation_7_12'
const legacyJSON = JSON.stringify({
  completed: true,
  submissions: {
    2: {
      source: '彼は行きません。',
      answer: '他要去。',
      result: { reference_translation: '他不去。', assessment: { result: 'reference_match' }, score: 100 },
    },
  },
})

afterEach(() => vi.unstubAllGlobals())

describe('migration of browser lesson translation progress', () => {
  it('only reads actual submitted answers for the signed-in account', () => {
    const storage = browserStorage()
    storage.setItem(legacyKey, legacyJSON)
    storage.setItem('lesson_translation_17_12', legacyJSON)
    storage.setItem('lesson_translation_7_0', legacyJSON)
    storage.setItem('lesson_translation_7_13', '{invalid')
    storage.setItem('lesson_translation_7_14', '{"completed":true}')
    storage.setItem('lesson_read_7_2', '1')
    expect(readLegacyLessonTranslations(storage, 7)).toEqual([{
      key: legacyKey, raw: legacyJSON, lessonId: 12, submissions: [{
        sentence_index: 2, source: '彼は行きません。', answer: '他要去。', reference_translation: '他不去。',
      }],
    }])
  })

  it('keeps the stored answers on error and removes them after server confirmation', async () => {
    const storage = browserStorage()
    vi.stubGlobal('localStorage', storage)
    storage.setItem('token', 'session-token')
    storage.setItem(legacyKey, legacyJSON)
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    await expect(syncLegacyLessonTranslations(7, signal)).rejects.toThrow()
    expect(storage.getItem(legacyKey)).toBe(legacyJSON)
    await syncLegacyLessonTranslations(7, signal)
    expect(storage.getItem(legacyKey)).toBeNull()
    expect(fetch.mock.lastCall?.[0]).toBe('/api/v1/lessons/12/translation-progress/import')
    expect(JSON.parse(fetch.mock.lastCall?.[1].body)).toEqual({ submissions: [{
      sentence_index: 2, source: '彼は行きません。', answer: '他要去。', reference_translation: '他不去。',
    }] })
  })
})
