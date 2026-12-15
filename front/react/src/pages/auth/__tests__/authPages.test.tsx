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
