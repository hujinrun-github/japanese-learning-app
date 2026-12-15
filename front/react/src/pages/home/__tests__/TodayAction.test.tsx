import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { beforeAll, expect, it } from 'vitest'
import type { TodayStudyPlan } from '@/api/studyplan'
import type { DailyReading } from '@/components/studyplan/dailyReading'
import { TodayStudyCard } from '@/components/studyplan/TodayStudyCard'
import zh from '@/i18n/locales/zh'
import { TodayAction } from '../TodayAction'
import { homeStudyPresentation } from '../studyPresentation'

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
})
const reading: DailyReading = {
  level: 'N5', status: 'ready', read: 1, total: 2, offsets: {}, retry: () => {}, swap: () => {},
  unread: [{ id: 31, title: '駅で', jlpt_level: 'N5', tags: [], char_count: 90, completed: false }],
}
const plan: TodayStudyPlan = {
  has_plan: true, rest_day: false, reason: 'study_day', total_minutes: 30, title: '计划', date: '2026-12-15', timezone: 'Asia/Shanghai',
  slots: [{ id: 'night', title: '晚间', time: '20:00', duration_minutes: 30, tasks: [
    { id: 'words', title: '单词', path: '/words/review', minutes: 20, description: '', completed: false,
      word_review: { level: 'all', target: 17, completed: 5, due_remaining: 23 } },
    { id: 'text', title: '精读', path: '/lesson', minutes: 10, description: '', completed: false },
  ] }],
}
it.each([
  [false, false, '继续练习', '今日先练 12 词，共 23 词到期', 'plan_task=words&amp;limit=12'],
  [true, false, '开始阅读', '駅で', 'href="/lesson/31"'],
  [true, true, '今日计划已全部完成', '调整计划', 'href="/study-plan"'],
] as const)('offers the next task after words %s and reading %s', (words, text, ...expected) => {
  const slot = plan.slots[0]
  const today = { ...plan, slots: [{ ...slot, tasks: slot.tasks.map(task => ({ ...task, completed: task.id === 'text' ? text : words })) }] }
  const html = renderToStaticMarkup(<StaticRouter location="/"><I18nextProvider i18n={i18n}>
    <TodayAction view={homeStudyPresentation(today, false, '', i18n.t)} reading={reading} scheduled={today} daily={null} />
  </I18nextProvider></StaticRouter>)
  for (const label of [...expected, 'href="/study-plan"']) expect(html).toContain(label)
})

it.each([
  ['reading first', true, false],
  ['resuming words', false, false],
  ['standalone plan', true, true],
] as const)('keeps one full set of reading actions when %s', (_, wordsDone, standalone) => {
  const slot = plan.slots[0]
  const [words, text] = slot.tasks
  const today = { ...plan, slots: [{ ...slot, tasks: [text, { ...words, completed: wordsDone }] }] }
  const view = homeStudyPresentation(today, false, '', i18n.t)
  const choices = {
    ...reading, offsets: { 'night/text': 1 },
    unread: [...reading.unread, { ...reading.unread[0], id: 32, title: '雨の日' }],
  }
  const html = renderToStaticMarkup(<StaticRouter location={standalone ? '/study-plan' : '/'}>
    <I18nextProvider i18n={i18n}>
      {!standalone && <TodayAction view={view} reading={choices} scheduled={today} daily={null} />}
      <TodayStudyCard reading={choices} plan={today} primaryTask={standalone ? undefined : view.primaryTask}
        loading={false} error="" pendingTask={null} onToggle={() => {}} />
    </I18nextProvider>
  </StaticRouter>)
  const list = html.slice(html.indexOf('<ul>'))
  for (const label of ['开始阅读', '换一篇', '自己挑选', '全部课文']) {
    expect(html.split(label)).toHaveLength(2)
    expect(list.includes(label)).toBe(standalone || !wordsDone)
  }
  expect(list).toContain('aria-label="完成晚间：精读"')
  expect(list).toContain('href="/lesson/32"')
  expect(list).toContain('雨の日')
  expect(list).not.toContain('駅で')
})

it('keeps controls for a later slot with the same reading task id', () => {
  const slot = plan.slots[0]
  const first = { ...slot, tasks: [slot.tasks[1]] }
  const today = { ...plan, slots: [first, { ...first, id: 'later', title: '睡前' }] }
  const view = homeStudyPresentation(today, false, '', i18n.t)
  const html = renderToStaticMarkup(<StaticRouter location="/"><I18nextProvider i18n={i18n}>
    <TodayStudyCard reading={reading} plan={today} primaryTask={view.primaryTask}
      loading={false} error="" pendingTask={null} onToggle={() => {}} />
  </I18nextProvider></StaticRouter>)
  const [evening, later] = html.split('<h3>睡前</h3>')
  expect(evening).not.toContain('开始阅读')
  expect(later).toContain('开始阅读')
})
