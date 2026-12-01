import { describe, expect, it } from 'vitest'
import type { Sentence } from '@/types/api'
import {
  getCompletedLessonIDs, isLessonCompleted, loadLessonTranslationSubmissions, saveLessonTranslationSubmissions,
  type LessonTranslationSubmission,
} from './lessonTranslationProgress'

const sentences: Sentence[] = [
  { index: 2, tokens: [{ surface: '彼は行きません。', reading: '' }], chinese: '他不去。', start_ms: 0, end_ms: 0 },
  { index: 5, tokens: [{ surface: '雨が降りました。', reading: '' }], chinese: '下雨了。', start_ms: 0, end_ms: 0 },
]

const incorrect: LessonTranslationSubmission = {
  source: '彼は行きません。',
  answer: '他要去。',
  result: { assessment: { result: 'meaning_changed' }, reference_translation: '他不去。', score: 0 },
}

const uncertain: LessonTranslationSubmission = {
  source: '雨が降りました。',
  answer: '那天下雨了。',
  result: { assessment: { result: 'unrecognized' }, reference_translation: '下雨了。', score: null },
}

function browserStorage() {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

describe('lesson translation progress', () => {
  it('persists partial progress and only completes after every sentence has a grading result', () => {
    const storage = browserStorage()
    saveLessonTranslationSubmissions(storage, 7, 1, sentences, { 2: incorrect })
    expect(getCompletedLessonIDs(storage, 7)).toEqual([])
    const resumed = loadLessonTranslationSubmissions(storage, 7, 1, sentences)
    expect(resumed).toEqual({ 2: incorrect })
    saveLessonTranslationSubmissions(storage, 7, 1, sentences, { ...resumed, 5: uncertain })
    expect(getCompletedLessonIDs(storage, 7)).toEqual([1])
    expect(getCompletedLessonIDs(storage, 9)).toEqual([])
  })

  it.each([
    { name: 'missing reference', result: { assessment: { result: 'no_reference' as const }, reference_translation: '', score: null } },
    { name: 'different reference', result: { ...uncertain.result, reference_translation: '雨停了。' } },
  ])('does not count a result with $name', ({ result }) => {
    const storage = browserStorage()
    saveLessonTranslationSubmissions(storage, 7, 1, sentences, { 2: incorrect, 5: { ...uncertain, result } })
    expect(isLessonCompleted(storage, 7, 1)).toBe(false)
  })

  it('does not mark a lesson with zero questions complete', () => {
    const storage = browserStorage()
    saveLessonTranslationSubmissions(storage, 7, 1, [], {})
    expect(isLessonCompleted(storage, 7, 1)).toBe(false)
  })
})
