import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLegacyLessonTranslations, syncLegacyLessonTranslations } from './lessonTranslationProgress'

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
