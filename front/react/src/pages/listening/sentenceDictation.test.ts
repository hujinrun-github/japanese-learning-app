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
  ])('accepts %s', async (_name, answer) => {
    expect(await scoreSentenceDictation(sentence, answer)).toBe(100)
  })

  it.each([
    ['one substituted character', 'ねこはすき', 80],
    ['one omitted character', 'ねこすき', 80],
    ['one extra character', 'ねこががすき', 83],
    ['unrelated text', 'いぬをかう', 0],
    ['no answer', '　…！？', null],
  ])('scores %s', async (_name, answer, expected) => {
    expect(await scoreSentenceDictation([{ surface: 'ねこがすき。', reading: '' }], answer)).toBe(expected)
  })

  it('counts Unicode code points and keeps dakuten significant', async () => {
    expect(await scoreSentenceDictation([{ surface: '𠮷野', reading: '' }], '吉野')).toBe(50)
    expect(await scoreSentenceDictation([{ surface: 'が', reading: '' }], 'か\u3099')).toBe(100)
    expect(await scoreSentenceDictation([{ surface: 'が', reading: '' }], 'か')).toBe(0)
  })

  it('rejects an empty reference and reserves full marks for an exact match', async () => {
    expect(await scoreSentenceDictation([{ surface: '。', reading: '' }], 'ねこ')).toBeNull()
    expect(await scoreSentenceDictation([{ surface: 'あ'.repeat(301), reading: '' }], 'あ'.repeat(300))).toBe(99)
  })
})

describe('alternate spellings in listening dictation', () => {
  const throat = [
    { surface: 'のど', reading: '' },
    { surface: 'も', reading: '' },
    { surface: '少し', reading: 'すこし' },
    { surface: '痛い', reading: 'いたい' },
    { surface: 'です', reading: '' },
    { surface: '。', reading: '' },
  ]

  it.each([
    '喉も少し痛いです。',
    '喉もすこし痛いです。',
    'のどもすこしいたいです。',
  ])('accepts %s against a partly kana reference', async (answer) => {
    expect(await scoreSentenceDictation(throat, answer)).toBe(100)
  })

  it('uses the dictionary when a reference token has no reading', async () => {
    expect(await scoreSentenceDictation([{ surface: '猫が好きです。', reading: '' }], 'ねこがすきです')).toBe(100)
  })

  it('keeps different kanji homophones and incorrect particles distinct', async () => {
    const park = [{ surface: '公園', reading: 'こうえん' }, { surface: 'に', reading: '' }, { surface: '行く', reading: 'いく' }]
    expect(await scoreSentenceDictation(park, '講演に行く')).toBeLessThan(100)
    expect(await scoreSentenceDictation(throat, '喉が少し痛いです')).toBeLessThan(100)
  })
})
