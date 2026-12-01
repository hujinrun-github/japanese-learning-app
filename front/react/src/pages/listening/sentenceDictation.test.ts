import { describe, expect, it } from 'vitest'
import { scoreSentenceDictation } from './sentenceDictation'

const sentence = [
  { surface: '私', reading: 'わたし' },
  { surface: 'は', reading: '' },
  { surface: 'コーヒー', reading: '' },
  { surface: 'を', reading: '' },
  { surface: '飲み', reading: 'ノミ' },
  { surface: 'ます', reading: '' },
  { surface: '。', reading: '' },
]

describe('listening sentence dictation', () => {
  it.each([
    ['written form', '私はコーヒーを飲みます。'],
    ['mixed kanji and kana', 'わたしはコーヒーを飲みます'],
    ['kana and punctuation', '「わたしは　こーひーをのみます！」'],
    ['half-width kana and whitespace', '私 は\nｺｰﾋｰをのみます'],
  ])('accepts %s', (_name, answer) => {
    expect(scoreSentenceDictation(sentence, answer)).toBe(100)
  })

  it.each([
    ['one substituted character', 'ねこはすき', 80],
    ['one omitted character', 'ねこすき', 80],
    ['one extra character', 'ねこががすき', 83],
    ['unrelated text', 'いぬをかう', 0],
    ['no answer', '　…！？', null],
  ])('scores %s', (_name, answer, expected) => {
    expect(scoreSentenceDictation([{ surface: 'ねこがすき。', reading: '' }], answer)).toBe(expected)
  })

  it('counts Unicode code points and keeps dakuten significant', () => {
    expect(scoreSentenceDictation([{ surface: '𠮷野', reading: '' }], '吉野')).toBe(50)
    expect(scoreSentenceDictation([{ surface: 'が', reading: '' }], 'か\u3099')).toBe(100)
    expect(scoreSentenceDictation([{ surface: 'が', reading: '' }], 'か')).toBe(0)
  })

  it('rejects an empty reference and reserves full marks for an exact match', () => {
    expect(scoreSentenceDictation([{ surface: '。', reading: '' }], 'ねこ')).toBeNull()
    expect(scoreSentenceDictation([{ surface: 'あ'.repeat(301), reading: '' }], 'あ'.repeat(300))).toBe(99)
  })
})
