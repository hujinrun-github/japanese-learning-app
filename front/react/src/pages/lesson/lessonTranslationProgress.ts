import { apiFetch } from '@/api/client'
import type { TranslationAssessment } from '@/types/api'

export interface SentenceTranslationResult {
  reference_translation: string
  assessment: TranslationAssessment
  score: number | null
}

export interface LessonTranslationSubmission extends SentenceTranslationResult {
  sentence_index: number
  answer: string
}

export interface LessonTranslationProgress {
  sentence_indexes: number[]
  submissions: LessonTranslationSubmission[]
}

export function getLessonTranslationState(sentenceIndexes: number[], submissions: LessonTranslationSubmission[]) {
  const submitted = new Set(submissions
    .filter(submission => submission.assessment.result !== 'no_reference')
    .map(submission => submission.sentence_index))
  return {
    answered: sentenceIndexes.filter(index => submitted.has(index)).length,
    firstUnanswered: sentenceIndexes.findIndex(index => !submitted.has(index)),
  }
}

interface LegacySubmission {
  sentence_index: number
  source: string
  reference_translation: string
  answer: string
}

export function readLegacyLessonTranslations(storage: Pick<Storage, 'length' | 'key' | 'getItem'>, userId: number) {
  const prefix = `lesson_translation_${userId}_`
  const lessons = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (!key?.startsWith(prefix)) continue
    const suffix = key.slice(prefix.length)
    const lessonId = Number(suffix)
    const raw = storage.getItem(key)
    if (!/^[1-9]\d*$/.test(suffix) || !Number.isSafeInteger(lessonId) || !raw) continue
    try {
      const record = JSON.parse(raw) as {
        submissions?: Record<string, { source?: unknown; answer?: unknown; result?: { reference_translation?: unknown } }>
      } | null
      const submissions: LegacySubmission[] = []
      for (const [position, item] of Object.entries(record?.submissions ?? {})) {
        const sentenceIndex = Number(position)
        const source = item?.source
        const answer = item?.answer
        const reference = item?.result?.reference_translation
        if (!/^(0|[1-9]\d*)$/.test(position) || !Number.isSafeInteger(sentenceIndex) ||
          typeof source !== 'string' || !source.trim() || typeof answer !== 'string' || !answer.trim() ||
          typeof reference !== 'string' || !reference.trim()) continue
        submissions.push({ sentence_index: sentenceIndex, source, answer, reference_translation: reference })
      }
      if (submissions.length) lessons.push({ key, raw, lessonId, submissions })
    } catch {
      // Ignore malformed entries from older clients.
    }
  }
  return lessons
}

export async function syncLegacyLessonTranslations(userId: number, signal: AbortSignal) {
  const token = localStorage.getItem('token')
  if (!token) return
  const canContinue = () => !signal.aborted && localStorage.getItem('token') === token
  for (const { key, raw, lessonId, submissions } of readLegacyLessonTranslations(localStorage, userId)) {
    for (let start = 0; start < submissions.length; start += 40) {
      if (!canContinue()) return
      await apiFetch<void>('POST', `/api/v1/lessons/${lessonId}/translation-progress/import`, {
        submissions: submissions.slice(start, start + 40),
      }, signal)
    }
    if (canContinue() && localStorage.getItem(key) === raw) localStorage.removeItem(key)
  }
}
