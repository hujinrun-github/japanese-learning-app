import { safeReturnTo } from '@/router/returnTo'
import { forms, type Attempt } from './model'

export type Work = {
  ID: string
  Path: string
  Title: string
  Changed: number
  Draft: string
  Original: string
  Step: string
  First: Attempt
  Last: Attempt
  Due: string
  Aid: string
  Heard: boolean
  Read: boolean
}
export type Task = {
  link: string
  title: string
  count: number
  resume?: boolean
  sound?: boolean
  reason?: string
  slot?: string
  task?: string
}
export function chooseTask(tasks: Task[], quiet: boolean) {
  const available = tasks.filter((t) => t.count > 0 && !(quiet && t.sound))
  return available.find((t) => t.resume) ?? available[0]
}
export function section(path: string, search: string) {
  const v = new URLSearchParams(search).get('view')
  if (path === '/' || path === '/study-plan' || (path === '/study' && v === 'today')) return 'today'
  if (path === '/study' && (v === 'summary' || v === 'stats')) return 'stats'
  if (/^\/(notes|mistakes|favorites)(\/|$)/.test(path) || (path === '/study' && v === 'review'))
    return 'review'
  if (/^\/(settings|search|errata)/.test(path)) return ''
  return 'solo'
}
export function focus(path: string, search: string) {
  const p = new URLSearchParams(search)
  return (
    (path === '/grammar' && p.has('focus')) ||
    /^\/(words\/review|lesson\/[^/]+|grammar\/[^/]+|listening\/[^/]+|writing\/(questions|practice)|translation\/practice)(\/|$)/.test(
      path,
    ) ||
    (path === '/speaking' && p.has('material_id')) ||
    (path === '/study' &&
      (p.has('source') || ['item', 'retry', 'deep', 'read', 'words'].includes(p.get('view') || '')))
  )
}
export function mistakeLink(key: string, path: string) {
  if (path && safeReturnTo(path) === '/') return ''
  const numbered = /^(?:translation|sentence):([1-9]\d*)(?::(?:jp2cn|cn2jp))?$/.exec(key)
  if (numbered) return '/translation/practice?mode=free&sentence_id=' + numbered[1]
  const voiced = /^speaking:([1-9]\d*)(?::voice)?$/.exec(key)
  if (voiced) return '/speaking?material_id=' + voiced[1]
  const ability = /^word:([1-9]\d*):([0-7])$/.exec(key)
  if (ability && !path) return '/words/review?word_id=' + ability[1] + '&form=' + ability[2]
  const word = /^word:([1-9]\d*):(dictation|reading)$/.exec(key)
  if (word) return '/words/review?word_id=' + word[1] + (word[2] === 'dictation' ? '&mode=dictation' : '')
  const grammar = /^grammar:([1-9]\d*):([1-9]\d*)$/.exec(key)
  return grammar ? '/grammar/' + grammar[1] + '?quiz=1#quiz-' + grammar[2] : path
}
export function withBack(path: string, back: string) {
  if (!path || safeReturnTo(path) === '/') return '/'
  const u = new URL(path, 'https://local.invalid')
  u.searchParams.set('back', safeReturnTo(back))
  return u.pathname + u.search + u.hash
}
export function workLabel(w: Work, label: (value: string) => string = (value) => value) {
  const [kind, material, part] = w.ID.split(':')
  if (kind === 'grammar') return label('语法') + ' · ' + material + ' / ' + part
  return (
    label(
      (
        {
          word: forms[Number(part)],
          lesson: '阅读取证',
          detail: '阅读理解',
          particle: '语法辨析',
          listening: '听写',
          grammar: '语法',
          translation: part === 'cn2jp' ? '中译日' : '日译中',
          writing: '写作',
          question: '写作',
          speaking: '口语',
          shadowing: '跟读',
        } as Record<string, string>
      )[kind],
    ) +
    ' · ' +
    w.Title
  )
}
export function pending(w: Work) {
  return ['draft', 'retry', 'revise'].includes(w.Step)
}
