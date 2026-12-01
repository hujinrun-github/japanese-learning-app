import type { Sentence, TranslationAssessment } from '@/types/api'

export interface SentenceTranslationResult {
  reference_translation: string
  assessment: TranslationAssessment
  score: number | null
}

export interface LessonTranslationSubmission {
  source: string
  answer: string
  result: SentenceTranslationResult
}

type Submissions = Record<number, LessonTranslationSubmission>
type ReadStorage = Pick<Storage, 'getItem'>
type WriteStorage = Pick<Storage, 'getItem' | 'setItem'>

function progressPrefix(userId: number) {
  return `lesson_translation_${userId}_`
}

function readProgress(storage: ReadStorage, userId: number, lessonId: number) {
  try {
    const value = storage.getItem(`${progressPrefix(userId)}${lessonId}`)
    return value ? JSON.parse(value) as { completed?: boolean; submissions?: Submissions } : null
  } catch {
    return null
  }
}

export function lessonSentenceSource(sentence: Sentence): string {
  return sentence.tokens.map(token => token.surface).join('')
}

function matchingSubmissions(sentences: Sentence[], submissions: Submissions): Submissions {
  return Object.fromEntries(sentences.flatMap(sentence => {
    const submission = submissions[sentence.index]
    const result = submission?.result
    if (typeof submission?.answer !== 'string' || !submission.answer.trim() || submission.source !== lessonSentenceSource(sentence) ||
      !result?.reference_translation || result.reference_translation !== sentence.chinese?.trim()) return []

    switch (result.assessment?.result) {
      case 'reference_match':
      case 'equivalent':
      case 'meaning_changed':
      case 'unrecognized':
        return [[sentence.index, submission]]
      default:
        return []
    }
  }))
}

export function countLessonTranslationSubmissions(sentences: Sentence[], submissions: Submissions): number {
  return Object.keys(matchingSubmissions(sentences, submissions)).length
}

export function loadLessonTranslationSubmissions(storage: ReadStorage, userId: number, lessonId: number, sentences: Sentence[]): Submissions {
  return matchingSubmissions(sentences, readProgress(storage, userId, lessonId)?.submissions ?? {})
}

export function saveLessonTranslationSubmissions(storage: WriteStorage, userId: number, lessonId: number, sentences: Sentence[], submissions: Submissions) {
  const matching = matchingSubmissions(sentences, submissions)
  const completed = sentences.length > 0 && Object.keys(matching).length === sentences.length
  try {
    storage.setItem(`${progressPrefix(userId)}${lessonId}`, JSON.stringify({ completed, submissions: matching }))
  } catch {
    // Keep the current exercise usable when browser storage is unavailable.
  }
}

export function isLessonCompleted(storage: ReadStorage, userId: number, lessonId: number): boolean {
  return readProgress(storage, userId, lessonId)?.completed === true
}

export function getCompletedLessonIDs(storage: Pick<Storage, 'length' | 'key' | 'getItem'>, userId: number): number[] {
  const prefix = progressPrefix(userId)
  const ids: number[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (!key?.startsWith(prefix)) continue
    const suffix = key.slice(prefix.length)
    const id = Number(suffix)
    if (/^[1-9]\d*$/.test(suffix) && Number.isSafeInteger(id) && isLessonCompleted(storage, userId, id)) ids.push(id)
  }
  return ids
}
