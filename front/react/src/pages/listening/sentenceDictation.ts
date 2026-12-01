import type { FuriganaToken } from '@/types/api'
import { katakanaToHiragana } from '@/util/furigana'

function normalize(text: string): string {
  return katakanaToHiragana(text.normalize('NFKC')).replace(/[\p{White_Space}\p{P}\p{Cf}]/gu, '')
}

export function hasDictationText(text: string): boolean {
  return normalize(text).length > 0
}

function extendDistances(prefix: number[], variant: string, answer: string[]): number[] {
  let previous = prefix
  for (const character of variant) {
    const next = [previous[0] + 1]
    for (let column = 1; column <= answer.length; column++) {
      next[column] = Math.min(
        previous[column] + 1,
        next[column - 1] + 1,
        previous[column - 1] + (character === answer[column - 1] ? 0 : 1),
      )
    }
    previous = next
  }
  return previous
}

export function scoreSentenceDictation(tokens: readonly FuriganaToken[], input: string): number | null {
  const answer = Array.from(normalize(input))
  if (answer.length === 0) return null

  let referenceLength = 0
  let distances = Array.from({ length: answer.length + 1 }, (_, index) => index)
  for (const token of tokens) {
    const surface = normalize(token.surface)
    if (!surface) continue
    referenceLength += Array.from(surface).length

    const written = extendDistances(distances, surface, answer)
    const reading = normalize(token.reading ?? '')
    if (reading === surface || !/^[ぁ-ゖゝゞー]+$/u.test(reading)) {
      distances = written
      continue
    }

    // Both spellings end at the same token boundary. Keep the best alignment
    // for each answer prefix so a sentence can mix kanji and kana freely.
    const kana = extendDistances(distances, reading, answer)
    distances = written.map((distance, column) => Math.min(distance, kana[column]))
  }

  if (referenceLength === 0) return null
  const edits = distances[answer.length]
  if (edits === 0) return 100
  const score = Math.round(100 * (1 - edits / Math.max(referenceLength, answer.length)))
  return Math.max(0, Math.min(99, score))
}
