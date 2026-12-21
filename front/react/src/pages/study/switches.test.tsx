import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import zh from '@/i18n/locales/zh'

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it.each([
  ['on', 'on', true, true],
  ['on', 'off', true, false],
  ['off', 'on', false, false],
  ['off', 'off', false, false],
] as const)('总入口 %s 和首页 %s 的组合', async (studio, home, active, recommend) => {
  vi.stubEnv('VITE_STUDY_V2', studio)
  vi.stubEnv('VITE_STUDY_HOME', home)
  const { Entry, homeEnabled } = await import('./entry')
  const nav = await import('@/components/layout/navigation')
  expect(homeEnabled).toBe(recommend)
  for (const items of [
    nav.DESKTOP_NAV_GROUPS.flatMap((group) => group.items),
    [...nav.MOBILE_PRIMARY_ITEMS, ...nav.MOBILE_MORE_ITEMS],
  ]) {
    const paths = items.map((item) => item.to)
    expect(paths.filter((path) => path === '/study')).toHaveLength(active ? 1 : 0)
    expect(paths).toEqual(expect.arrayContaining(['/lesson', '/words/review', '/study-plan']))
  }
  const html = renderToStaticMarkup(
    <StaticRouter location="/lesson/1">
      <I18nextProvider i18n={i18n}>
        <Entry />
      </I18nextProvider>
    </StaticRouter>,
  )
  expect(html.includes('href="/study"')).toBe(active)
  expect(html.includes('href="/study?view=review"')).toBe(active)
})
