import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { StaticRouter } from 'react-router-dom/server'
import { expect, it } from 'vitest'
import zh from '@/i18n/locales/zh'
import { NoteListPage } from './NoteListPage'

it.each([
  ['/notes', zh.notes.title],
  ['/notes?review=due', '笔记回顾'],
])('uses the correct list at %s', async (location, title) => {
  const i18n = createInstance()
  await i18n.init({ lng: 'zh', resources: { zh: { translation: zh } } })
  const html = renderToStaticMarkup(
    <StaticRouter location={location}><I18nextProvider i18n={i18n}><NoteListPage /></I18nextProvider></StaticRouter>,
  )
  expect(html).toContain(`>${title}</h1>`)
})
