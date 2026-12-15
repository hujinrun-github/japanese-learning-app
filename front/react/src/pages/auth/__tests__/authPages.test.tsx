import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import zh from '@/i18n/locales/zh'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { describe, expect, it } from 'vitest'
import { AuthProvider } from '@/contexts/AuthContext'
import { LoginPage } from '../LoginPage'
import { RegisterPage } from '../RegisterPage'
import { ForgotPasswordPage } from '../ForgotPasswordPage'
import { ResetPasswordPage } from '../ResetPasswordPage'

describe('account pages', () => {
  it.each([
    { Page: LoginPage, title: zh.auth.login.title },
    { Page: RegisterPage, title: zh.auth.register.title },
    { Page: ForgotPasswordPage, title: zh.auth.forgot.title },
    { Page: ResetPasswordPage, title: zh.auth.reset.title },
  ])('identifies the current task in the main heading for $title', ({ Page, title }) => {
    const i18n = createInstance()
    void i18n.init({ lng: 'zh', resources: { zh: { translation: zh } }, initAsync: false })
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <StaticRouter location="/?token=test"><AuthProvider><Page /></AuthProvider></StaticRouter>
      </I18nextProvider>,
    )
    expect(html).toMatch(/<main[ >]/)
    expect(html).toContain(`>${title}</h1>`)
    expect(html).toContain(zh.common.appName)
  })
})

it('offers a public scene alongside the working login form', async () => {
  const i18n = createInstance()
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
  const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}>
    <StaticRouter location="/login?returnTo=%2Flesson%2F9%2Fshadowing"><AuthProvider><LoginPage /></AuthProvider></StaticRouter>
  </I18nextProvider>)
  for (const text of ['便利店', 'レジ袋', '中文提示', '日语朗读', '遮住回答', '注册账号', 'type="password"', '/register?returnTo=%2Flesson%2F9%2Fshadowing']) {
    expect(html).toContain(text)
  }
  expect(html).not.toContain('新规注册')
})
