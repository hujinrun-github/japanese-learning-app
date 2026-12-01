import type { FuriganaToken } from '@/types/api'
import { katakanaToHiragana, toFuriganaTokens } from '@/util/furigana'

const HAN = /\p{Script=Han}/u
const KANA_READING = /^[ぁ-ゖゝゞー]+$/u

function normalize(text: string): string {
  return katakanaToHiragana(text.normalize('NFKC')).replace(/[\p{White_Space}\p{P}\p{Cf}]/gu, '')
}

function kanaReading(token: FuriganaToken): string {
  const reading = normalize(token.reading ?? '')
  return KANA_READING.test(reading) ? reading : ''
}

export function hasDictationText(text: string): boolean {
  return normalize(text).length > 0
}

interface Spelling {
  text: string
  fromReading: boolean
}

function spellings(token: FuriganaToken): Spelling[] {
  const text = normalize(token.surface)
  if (!text) return []
  const reading = kanaReading(token)
  const written = { text, fromReading: false }
  return reading && reading !== text ? [written, { text: reading, fromReading: true }] : [written]
}

interface AnswerEdge {
  from: number
  character: string
  fromReading: boolean
}

function buildAnswerGraph(tokens: readonly FuriganaToken[]): AnswerEdge[][] {
  const nodes: AnswerEdge[][] = [[]]
  for (const token of tokens) {
    const start = nodes.length - 1
    const endings: AnswerEdge[] = []
    for (const form of spellings(token)) {
      const characters = Array.from(form.text)
      const last = characters.pop()!
      let from = start
      for (const character of characters) {
        from = nodes.push([{ from, character, fromReading: form.fromReading }]) - 1
      }
      endings.push({ from, character: last, fromReading: form.fromReading })
    }
    if (endings.length) nodes.push(endings)
  }
  return nodes
}

function extendDistances(prefix: number[], spelling: Spelling, answer: AnswerEdge[][]): number[] {
  let previous = prefix
  for (const character of spelling.text) {
    const next = [previous[0] + 1]
    for (let column = 1; column < answer.length; column++) {
      let distance = previous[column] + 1
      for (const edge of answer[column]) {
        // A written kana may match a kanji reading. Two different written
        // words must not match solely because their readings are identical.
        const matches = edge.character === character && !(edge.fromReading && spelling.fromReading)
        distance = Math.min(distance, next[edge.from] + 1, previous[edge.from] + (matches ? 0 : 1))
      }
      next[column] = distance
    }
    previous = next
  }
  return previous
}

function scoreTokens(reference: readonly FuriganaToken[], answer: AnswerEdge[][], scale: number): number {
  // All spellings of a token share their start and end positions, so each
  // prefix keeps the best alignment without enumerating whole sentences.
  let distances = [0]
  for (const edges of answer.slice(1)) {
    distances.push(Math.min(...edges.map(edge => distances[edge.from] + 1)))
  }

  for (const token of reference) {
    const [written, reading] = spellings(token)
    if (!written) continue
    const writtenDistances = extendDistances(distances, written, answer)
    if (reading) {
      const readingDistances = extendDistances(distances, reading, answer)
      distances = writtenDistances.map((distance, column) => Math.min(distance, readingDistances[column]))
    } else {
      distances = writtenDistances
    }
  }

  const edits = distances[distances.length - 1]
  if (edits === 0) return 100
  return Math.max(0, Math.min(99, Math.round(100 * (1 - edits / scale))))
}

export async function scoreSentenceDictation(tokens: readonly FuriganaToken[], input: string): Promise<number | null> {
  const reference = tokens.map(token => token.surface).join('')
  const referenceLength = Array.from(normalize(reference)).length
  const answer = normalize(input)
  if (!answer || referenceLength === 0) return null

  const scale = Math.max(referenceLength, Array.from(answer).length)
  const writtenAnswer = buildAnswerGraph([{ surface: answer, reading: '' }])
  const baseline = scoreTokens(tokens, writtenAnswer, scale)
  if (baseline === 100) return baseline

  const needsAnswerReading = HAN.test(answer)
  const needsReferenceReading = tokens.some(token => HAN.test(token.surface) && !kanaReading(token))
  if (!needsAnswerReading && !needsReferenceReading) return baseline

  const [answerTokens, referenceTokens] = await Promise.all([
    needsAnswerReading ? toFuriganaTokens(input.normalize('NFKC')) : null,
    needsReferenceReading ? toFuriganaTokens(reference.normalize('NFKC')) : null,
  ])
  const answerGraph = answerTokens ? buildAnswerGraph(answerTokens) : writtenAnswer
  const score = Math.max(baseline, scoreTokens(tokens, answerGraph, scale))
  return referenceTokens && score !== 100 ? Math.max(score, scoreTokens(referenceTokens, answerGraph, scale)) : score
}
