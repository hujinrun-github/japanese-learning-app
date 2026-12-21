const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')

;(async () => {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0 } })
  await vite.listen()
  const base = vite.resolvedUrls.local[0]
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1360, height: 960 } })
  page.setDefaultTimeout(5500)
  try {
    await page.goto(base + 'register?returnTo=%2Fstudy')
    const fields = page.locator('form input')
    for (const [i, v] of ['海辺', 'home@example.test', 'Browser-test-123', 'Browser-test-123'].entries())
      await fields.nth(i).fill(v)
    await page.locator('form button[type=submit]').click()
    const click = (name) =>
      page.locator('.study').getByRole('button', { name, exact: true }).first().click()
    await click('单词')
    const response = await page.evaluate(async () => {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + localStorage.getItem('token'),
      }
      const today = (await (await fetch('/api/v1/study', { headers })).json()).data.Day
      const task = {
        id: 'listen',
        title: '听一段对话',
        description: '复听一句',
        path: '/listening',
        minutes: 10,
      }
      const result = await fetch('/api/v1/study-plan', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          title: '每日听读',
          timezone: 'UTC',
          start_date: today,
          end_date: today,
          time: '09:00',
          duration_minutes: 20,
          reminder_minutes: 5,
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          words: 3,
          grammar: 1,
          reading: 1,
          speaking: 0,
          writing: 0,
          translation: 0,
          time_slots: [
            { id: 'morning', title: '早间', time: '09:00', duration_minutes: 10, tasks: [task] },
            { id: 'evening', title: '晚间', time: '20:00', duration_minutes: 10, tasks: [task] },
          ],
        }),
      })
      return result.ok ? '' : await result.text()
    })
    assert.equal(response, '')
    await click('改札口')
    await click('拼读')
    await page.getByLabel('输入答案').fill('かいさ')
    await page.getByRole('link', { name: '首页', exact: true }).first().click()
    await page.getByText('继续未完成的练习', { exact: false }).first().waitFor()
    const main = page.locator('a[href="/study?view=item&id=v32"]')
    assert.equal(await main.count(), 1)
    for (const period of ['早间', '晚间']) {
      const box = page.getByLabel('完成' + period + '：听一段对话')
      await box.waitFor({ state: 'attached' })
      assert.equal(await box.count(), 1)
      assert.equal(await box.isChecked(), false)
    }
    mkdirSync('../../docs/study-v2/screens', { recursive: true })
    await page.screenshot({ animations: 'disabled', path: '../../docs/study-v2/screens/home.png' })
    await main.click()
    await page.getByLabel('输入答案').waitFor()
    assert.equal(await page.getByLabel('输入答案').inputValue(), 'かいさ')
    console.log('A01 scheduled primary action and draft resume passed')
  } catch (e) {
    console.error((await page.locator('body').innerText()).slice(0, 600))
    throw e
  } finally {
    await browser.close()
    await vite.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
