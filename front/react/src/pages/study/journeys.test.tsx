import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { expect, it } from 'vitest'
import { Outcomes, Review, Today } from './Plan'
import { WordAbility } from './entry'
import type { Study } from './model'

const day = '2026-12-20'
// Only the server fields the component reads are needed by each scenario.
type Sample<T> = T extends object ? { [K in keyof T]?: Sample<T[K]> } : T
function scenario(fields: Sample<Study>): Study {
  return fields as Study
}

const actions = {
  send: async () => undefined,
  open: () => {},
  go: () => {},
}

it.each([
  ['首次', true, false, ['intro'], '初次练习', '开始学习'],
  ['回归无旧题', false, true, [], '今天可以收工了', '自选材料'],
  ['回归有旧题', false, true, ['day1'], '欢迎回来', '开始学习'],
  ['安静只剩听力', false, false, [], '安静模式暂缓', '自选材料'],
] as const)('今日入口 %s', (_, first, returning, list, reason, action) => {
  const quiet = !first && !returning
  const s = scenario({
    Day: day,
    Prefs: { Theme: 0, Usual: 8, Minutes: 3, Quiet: quiet },
    Items: { intro: { Title: '新授', Cost: 3 }, day1: { Title: '跨天听力', Cost: 2 } },
    Due: { commute: { ID: 'day1' } },
    Plan: {
      First: first,
      Return: returning,
      List: [...list],
      Held: quiet ? { commute: reason } : {},
    },
  })
  const html = renderToStaticMarkup(
    <StaticRouter location="/study">
      <Today {...actions} s={s} />
    </StaticRouter>,
  )
  expect(html).toContain(reason)
  expect(html).toContain(action)
  expect(html.includes('开始学习')).toBe(list.length > 0)
  expect(html.includes('新授')).toBe(first)
  expect(html).toContain('收工')
  expect(html).toContain('常用 8 分钟')
})

it('换题已验证且耗尽时仍能回到两个原句，只有时间置顶', () => {
  const wrong = { Day: '2026-12-19', Result: '错误', Correct: false }
  const s = scenario({
    Day: day,
    Plan: { Next: { place1: '', time1: '' } },
    First: { place1: wrong, time1: wrong },
    Last: { place1: { Correct: true }, time1: wrong },
    Items: {
      place1: { Title: '找伞地点', Blind: true, Pos: 1, NBook: 1 },
      time1: { Title: '取伞时间', Blind: true, Pos: 3, NBook: 1 },
    },
    Materials: [{}, { Title: '蓝伞' }],
    Notes: {},
    Due: {
      place1: { ID: 'place1', Day: day, ResolvedBy: 'voice1', Weak: '' },
      time1: { ID: 'time1', Day: day, Weak: 'time1' },
    },
  })
  const html = renderToStaticMarkup(
    <StaticRouter location="/study">
      <Review {...actions} s={s} />
    </StaticRouter>,
  )
  const [, time, place] = html.split('<section>')
  expect(html).toContain('到期 2 项 · 优先复核 1 项')
  expect(time).toContain('昨天 · 漏听了时间')
  expect(time).toContain('回听第 4 句')
  expect(place).toContain('普通复习 · 今天')
  expect(place).toContain('已通过换题验证')
  expect(place).toContain('回听第 2 句')
  for (const card of [place, time]) {
    expect(card).toContain('待新题')
    expect(card).toContain('原题回练')
    expect(card).not.toContain('提前加练')
  }
})

it('成果分开呈现跨周练习日、正式首答、小测、自评和原题重做', () => {
  const first = { Day: day, First: true, New: true }
  const s = scenario({
    Day: day,
    Prefs: { Goal: 4 },
    Due: {},
    Plan: { Held: {} },
    Items: {},
    Days: [day, '2026-12-14', '2026-12-13', '2026-11-21', '2026-11-20'],
    History: [
      { ...first, Formal: true, Result: '独立' },
      { ...first, Formal: true, Result: '错误' },
      { ...first, Formal: true, Result: '辅助' },
      { ...first, Quiz: true, Result: '辅助' },
      { ...first, Quiz: true, Result: '独立' },
      { ...first, Quiz: true, ID: 'qreply', Self: true },
      { ...first, Quiz: true, New: false, Result: '辅助' },
      { ...first, First: false, Result: '已纠正' },
      { ...first, Day: '2026-12-14', Early: true },
      { ...first, Day: '2026-12-13', Formal: true, Result: '独立' },
    ],
  })
  const html = renderToStaticMarkup(<Outcomes {...actions} s={s} summary={false} />)
  for (const label of [
    '本周 2 / 4 天',
    '近 7 天练习 2 天 · 近 30 天练习 4 天',
    '<h1>1 / 3</h1>',
    '自评 1 · 重做 1 · 提前加练 1',
    '独立答对 1 / 2 · 回信自评 1 次',
  ]) {
    expect(html).toContain(label)
  }
})

it.each([
  ['gateRead0', 'item', 'gateRead0'],
  ['', 'retry', 'v32'],
])('原队列只给同词最高优先级的一个入口 %s', (next, view, id) => {
  const s = scenario({
    Day: day,
    Plan: { Next: { v32: next } },
    Items: {
      v32: { ID: 'v32', Word: '改札口', F: 3, Target: 'v32' },
      v12: { Word: '改札口', F: 1 },
      v31: { Word: '西口', F: 3 },
      v52: { Word: '改札口', F: 5 },
    },
    Due: {
      v31: { ID: 'v31', Weak: 'v31', Day: '2026-12-15' },
      v12: { ID: 'v12', Day: '2026-12-17' },
      v52: { ID: 'v52', Weak: 'v52', Day: '2026-12-21' },
      v32: { ID: 'v32', Weak: 'v32', Day: day },
    },
  })
  const html = renderToStaticMarkup(
    <StaticRouter location="/study">
      <WordAbility word="改札口" s={s} />
    </StaticRouter>,
  )
  expect(html.match(/<a /g)).toHaveLength(1)
  expect(html).toContain(`href="/study?view=${view}&amp;id=${id}"`)
  expect(html).toContain('先练拼读 · 返回后评级')
})
