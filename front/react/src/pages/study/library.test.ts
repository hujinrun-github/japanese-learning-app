import { expect, it } from 'vitest'
import { section, focus, mistakeLink, chooseTask } from './library'
it.each([
  ['/', '', 'today', false],
  ['/study', '?view=today', 'today', false],
  ['/study', '', 'solo', false],
  ['/study', '?view=item&id=v32', 'solo', true],
  ['/study', '?view=review', 'review', false],
  ['/study', '?view=stats', 'stats', false],
  ['/lesson/1', '', 'solo', true],
  ['/speaking', '?material_id=1', 'solo', true],
  ['/writing/questions', '', 'solo', true],
  ['/translation/practice/grammar/2', '', 'solo', true],
] as const)('routes %s%s', (path, search, tab, practice) => {
  expect(section(path, search)).toBe(tab)
  expect(focus(path, search)).toBe(practice)
})
it.each([
  ['word:1:dictation', '/words/review', '/words/review?word_id=1&mode=dictation'],
  ['grammar:2:12', '/grammar/2', '/grammar/2?quiz=1#quiz-12'],
  ['other', '//example.org', ''],
  ['word:2:3', '', '/words/review?word_id=2&form=3'],
  ['grammar:1:2', '', '/grammar/1?quiz=1#quiz-2'],
  ['translation:12:jp2cn', '', '/translation/practice?mode=free&sentence_id=12'],
  ['speaking:2:voice', '', '/speaking?material_id=2'],
  ['other', '', ''],
])('recovers %s', (key, path, want) => expect(mistakeLink(key, path)).toBe(want))
it('skips empty review, preserves started work and quiet mode', () => {
  const blocked = { link: '/words/review?level=all', title: '词', count: 0 }
  const ready = { link: '/lesson/5', title: '文', count: 1 }
  const active = { link: '/speaking?material_id=2', title: '说', count: 1, resume: true, sound: true }
  expect(chooseTask([blocked], false)).toBeUndefined()
  expect(chooseTask([blocked, ready, active], false)).toBe(active)
  expect(chooseTask([blocked, active, ready], true)).toBe(ready)
})
