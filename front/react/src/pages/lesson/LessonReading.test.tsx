import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import zh from '@/i18n/locales/zh'
import type { Sentence } from '@/types/api'
import { LessonReading } from './LessonReading'
import styles from './LessonReading.module.css'

const i18n = createInstance()

beforeAll(async () => {
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderLesson() {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LessonReading lessonId={1} sentences={sentences} />
    </I18nextProvider>,
  )
}

const sentences: Sentence[] = [
  { index: 0, tokens: [{ surface: '朝', reading: 'あさ' }, { surface: 'です。', reading: '' }], chinese: '早上了。', start_ms: 0, end_ms: 0 },
  { index: 1, tokens: [{ surface: '散歩', reading: 'さんぽ' }, { surface: 'します。', reading: '' }], chinese: '我去散步。', start_ms: 0, end_ms: 0 },
]

describe('LessonReading', () => {
  it.each([
    { name: 'a lesson with text', sentences, expected: '日语原文' },
    { name: 'a lesson without text', sentences: [], expected: '暂无课文正文' },
  ])('renders $name', ({ sentences, expected }) => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <LessonReading lessonId={1} sentences={sentences} />
      </I18nextProvider>,
    )

    expect(html).toContain(expected)
    if (sentences.length > 0) {
      expect(html).toMatch(/<p[^>]*><ruby>.*朝.*<rt>あさ<\/rt><\/ruby>.*です。.*<ruby>.*散歩.*<rt>さんぽ<\/rt><\/ruby>.*します。.*<\/p>/)
      expect(html).toMatch(/aria-pressed="true"[^>]*>日语原文<\/button>/)
      expect(html).not.toContain('早上了。')
      expect(html).toContain('点选模式')
      expect(html).toContain('查词和语法')
      expect(html).toMatch(/data-lesson-end="\d+"/)
      expect(html).toContain('data-tap-mode="off"')
      expect(html).not.toContain('横向滚动')
      expect(html).not.toContain('aria-describedby')
      expect(html).not.toContain('轻点文字选中')
    }
  })

  it('keeps legacy unmarked lessons as one paragraph', () => {
    expect(renderLesson().match(/data-lesson-paragraph="\d+"/g)).toHaveLength(1)
  })

  it('offers translation practice without revealing Chinese answers in the original layout', () => {
    const html = renderLesson()
    expect(html).toMatch(/aria-pressed="false"[^>]*>翻译练习<\/button>/)
    expect(html).not.toContain('早上了。')
  })

  it.each([
    { layout: 'original', anchor: null },
    { layout: 'parallel', anchor: 'sentence-0' },
  ])('marks small tsu in body text and ruby in $layout reading', ({ anchor }) => {
    const lesson: Sentence[] = [{
      index: 0,
      tokens: [
        { surface: '学校', reading: 'がっこう' },
        { surface: 'へ行って、ピッツァを食べた。', reading: '' },
        { surface: 'ﾊｯ', reading: '' },
      ],
      chinese: '去学校吃了披萨。',
      start_ms: 0,
      end_ms: 0,
    }]
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <LessonReading lessonId={1} sentences={lesson} sentenceAnchor={anchor} />
      </I18nextProvider>,
    )

    const marker = (kana: string) => `<span class="${styles.sokuon}">${kana}</span>`
    expect(html).toContain(`<rt>が${marker('っ')}こう</rt>`)
    expect(html).toContain(`へ行${marker('っ')}て、ピ${marker('ッ')}ツァを食べた。`)
    expect(html).toContain(`ﾊ${marker('ｯ')}`)
    expect(html).not.toContain(marker('ツ'))
    expect([...html.matchAll(/data-lesson-offset="(\d+)"/g)].map((match) => Number(match[1])))
      .toEqual([0, 2, 16])
  })

  it('splits marked paragraphs without resetting annotation offsets', () => {
    const marked: Sentence[] = [
      { index: 0, tokens: [{ surface: '朝', reading: '' }], chinese: '早上了。', start_ms: 0, end_ms: 0, paragraph: 0 },
      { index: 1, tokens: [{ surface: '散歩', reading: '' }], chinese: '我去散步。', start_ms: 0, end_ms: 0, paragraph: 1 },
    ]
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <LessonReading lessonId={1} sentences={marked} />
      </I18nextProvider>,
    )

    expect(html.match(/data-lesson-paragraph="\d+"/g)).toHaveLength(2)
    // Offsets must stay continuous across the break, or saved annotations
    // would silently attach to the wrong text after a paragraph is inserted.
    const offsets = [...html.matchAll(/data-lesson-offset="(\d+)"/g)].map((match) => Number(match[1]))
    expect(offsets).toEqual([0, 1])
    expect(html).not.toContain('早上了。')
  })

  it('turns on tap selection by default on touch screens', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    const html = renderLesson()

    expect(html).toContain('data-tap-mode="on"')
    const hintId = html.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(hintId).toBeDefined()
    expect(html).toMatch(new RegExp(`id="${hintId}"[^>]*>轻点文字选中`))
  })
})
