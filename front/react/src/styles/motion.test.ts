// @ts-expect-error -- node:fs is available in Vitest but not in the browser build.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const stylesheet = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8')

describe('learner motion', () => {
  it.each([
    '../components/layout/PageShell.module.css',
    '../components/layout/BottomTabBar.module.css',
    '../pages/home/HomePage.module.css',
    '../pages/note/NoteDetailPage.module.css',
  ])('%s uses the easing already included in transition tokens', file => {
    const animations = stylesheet(file).match(/animation:[^;}]*var\(--transition-[^;}]+/g) ?? []
    expect(animations.length).toBeGreaterThan(0)
    for (const animation of animations) {
      expect(animation).not.toMatch(/\b(ease(-in-out|-in|-out)?|linear|cubic-bezier)\b/)
    }
  })

  it('removes stagger delays as well as motion when reduced motion is requested', () => {
    const reduced = stylesheet('./global.css').split('prefers-reduced-motion: reduce')[1]
    expect(reduced).toMatch(/animation:\s*none\s*!important/)
    expect(reduced).toMatch(/transition:\s*none\s*!important/)
  })

  it('leaves progress indicators still once the value has settled', () => {
    expect(stylesheet('../components/ui/ProgressBar.module.css')).not.toMatch(/animation:[^;]+infinite/)
  })
})
