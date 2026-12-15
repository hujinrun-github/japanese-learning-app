// @ts-expect-error -- Vitest runs in Node, the browser build omits Node typings.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./WordReviewPage.module.css', import.meta.url), 'utf8')

describe('word review motion', () => {
  it('keeps the single mounted face visible throughout the answer change', () => {
    expect(css).not.toMatch(/backface-visibility:\s*hidden|rotateY\(180deg\)/)
  })

  it.each(['cardFace', 'ratingRow', 'readingInputWrong', 'completedRound'])(
    'only animates .%s when the learner allows motion',
    (selector) => {
      const [base, motion] = css.split('@media (prefers-reduced-motion: no-preference)')
      const animation = new RegExp(`\\.${selector}\\s*{[^}]*animation:`)
      expect(base).not.toMatch(animation)
      expect(motion).toMatch(animation)
    },
  )
})
