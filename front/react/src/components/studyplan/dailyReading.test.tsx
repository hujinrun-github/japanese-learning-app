import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { StaticRouter } from 'react-router-dom/server'
import { beforeAll, expect, it } from 'vitest'
import zh from '@/i18n/locales/zh'
import type { LessonCatalogPage } from '@/pages/lesson/lessonCatalog'
import { readingSummary, rankUnread, isReadingTask, ReadingAction, type DailyReading } from './dailyReading'

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
})

const lessons: LessonCatalogPage['items'] = [
  { id: 1, title: '読んだ本', char_count: 160, completed: true, jlpt_level: 'N5', tags: [] },
  { id: 2, title: '山', char_count: 400, completed: true, jlpt_level: 'N5', tags: [] },
  { id: 3, title: '海', char_count: 150, completed: false, jlpt_level: 'N4', tags: [] },
  { id: 4, title: '休みの日', char_count: 310, completed: false, jlpt_level: 'N5', tags: [] },
  { id: 5, title: '駅で', char_count: 165, completed: false, jlpt_level: 'N5', tags: [] },
  { id: 6, title: '犬', char_count: 0, completed: false, jlpt_level: 'N5', tags: [] },
]

it.each([['/lesson', true], ['/lesson?level=N2', true], ['/lesson/34', false], ['/lesson/34/shadowing', false], ['/listening', false]])(
  'recommends only for a catalog task %s', (path, expected) => expect(isReadingTask(String(path))).toBe(expected),
)

it.each([[5, [5, 4, 6]], [10, [4, 5, 6]]] as const)('matches %i minutes without changing level or including read titles', (minutes, ids) => {
  const summary = readingSummary(lessons, 'N5')
  expect(summary).toMatchObject({ read: 2, total: 5 })
  expect(rankUnread(summary.unread, minutes).map(item => item.id)).toEqual(ids)
  expect(lessons[0].id).toBe(1)
})

function render(items: LessonCatalogPage['items'], status: DailyReading['status'] = 'ready') {
  const reading: DailyReading = {
    ...readingSummary(items, 'N5'), status, level: 'N5', retry: () => {}, offsets: {}, swap: () => {},
  }
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}><StaticRouter location="/">
      <ReadingAction reading={reading} minutes={5} taskKey="a/reading" />
    </StaticRouter></I18nextProvider>,
  )
}

it('opens one concrete unread article with manual alternatives', () => {
  const html = render(lessons)
  for (const item of ['駅で', 'N5', '165', 'href="/lesson/5"', '换一篇', 'href="/lesson?level=N5&amp;status=incomplete"', 'href="/lesson"']) expect(html).toContain(item)
  expect(html).not.toContain('href="/lesson/3"')
})

it.each([
  [lessons.slice(0, 4), 'ready', '休みの日'],
  [lessons.slice(0, 3), 'ready', '已全部读完'],
  [lessons.slice(2, 3), 'ready', '暂无 N5 课文'],
  [lessons, 'loading', '正在查找'],
  [lessons, 'error', '重试'],
] as const)('handles a limited selection or %s', (items, status, message) => {
  const html = render(items, status)
  expect(html).toContain(message)
  expect(html).not.toContain('换一篇')
  expect(html).toContain('href="/lesson"')
  if (status !== 'ready') expect(html).not.toContain('href="/lesson/5"')
})
