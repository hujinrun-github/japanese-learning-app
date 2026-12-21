import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { StaticRouter } from 'react-router-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { AuthProvider } from '@/contexts/AuthContext'
import zh from '@/i18n/locales/zh'
import { HomePage } from '../HomePage'

const i18n = createInstance()

beforeAll(async () => {
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
})

describe('home review plan navigation', () => {
  it('keeps analysis inline and hides notes until there are due entries', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/">
        <AuthProvider><I18nextProvider i18n={i18n}><HomePage /></I18nextProvider></AuthProvider>
      </StaticRouter>,
    )
    expect(html).toMatch(/<button [^>]*aria-expanded="false"[^>]*>显示解析<\/button>/)
    expect(html).not.toContain('笔记回顾')
  })

  it('opens the saved study plan from the learning tips card', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/">
        <AuthProvider>
          <I18nextProvider i18n={i18n}>
            <HomePage />
          </I18nextProvider>
        </AuthProvider>
      </StaticRouter>,
    )

    const reviewPlanLink = html.match(/<a\b[^>]*>查看复习计划 →<\/a>/)?.[0]
    expect(reviewPlanLink).toContain('href="/study-plan"')
  })
})
