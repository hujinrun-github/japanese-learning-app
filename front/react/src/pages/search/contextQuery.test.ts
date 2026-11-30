import { describe, expect, it } from 'vitest'
import { selectionKeyword, selectedControlKeyword, dictionaryTerms } from './contextQuery'

describe('dictionary lookup from study text', () => {
  it.each([
    { value: '明日東京へ行きます。', start: 2, end: 4, expected: '東京' },
    { value: '我明天去东京。', start: 4, end: 6, expected: '东京' },
    { value: '京都 旅行', start: 0, end: 5, expected: '京都 旅行' },
    { value: '𠮷野で散歩', start: 0, end: 3, expected: '𠮷野' },
    { value: '「勉強。」', start: 0, end: 5, expected: '勉強' },
    { value: '東京', start: 1, end: 1, expected: '' },
    { value: '東京', start: null, end: null, expected: '' },
    { value: '東京', start: -1, end: 1, expected: '' },
    { value: '東京', start: 0, end: 9, expected: '' },
    { value: '。', start: 0, end: 1, expected: '' },
    { value: '語'.repeat(101), start: 0, end: 101, expected: '' },
  ])('reads only the selected answer text: $value [$start, $end]', ({ value, start, end, expected }) => {
    expect(selectedControlKeyword(value, start, end)).toBe(expected)
  })

  it.each([
    ['  「勉強。」 ', '勉強'],
    ['〜てもいい。', '〜てもいい'],
    ['朝\n散歩', '朝散歩'],
    ['　。　', ''],
    ['語'.repeat(101), ''],
  ])('prepares %j for a search', (text, expected) => {
    expect(selectionKeyword(text)).toBe(expected)
  })

  it('keeps visible terms in sentence order and searches inflected terms by dictionary form', () => {
    expect(dictionaryTerms([
      { surface: '日本語' }, { surface: 'を' }, { surface: '勉強' },
      { surface: 'し', base: 'する' }, { surface: '。' }, { surface: '日本語' },
    ])).toEqual([
      { surface: '日本語', keyword: '日本語' }, { surface: 'を', keyword: 'を' },
      { surface: '勉強', keyword: '勉強' }, { surface: 'し', keyword: 'する' },
    ])
  })
})
