const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const route = '/words/review?level=all&queue=review&plan_slot=evening&plan_task=words&limit=20'
const queue = '/api/v1/words/queue'
const study = '/api/v1/study'
const fixture = process.env.REVIEW_CASE
const baseline = process.env.REVIEW_BASELINE === '1'

;(async () => {
  const { preview } = await import('vite')
  const vite = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  const origin = vite.resolvedUrls.local[0].replace(/\/$/, '')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage({ locale: 'zh-CN' })
    page.setDefaultTimeout(6000)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    const errors = []
    const headers = new Map()
    page.on('response', (r) => {
      const u = new URL(r.url())
      if (r.request().resourceType() === 'document' || u.pathname.startsWith('/assets/index-'))
        headers.set(u.pathname, r.headers()['cache-control'])
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      window.metrics = {}
      document.addEventListener(
        'click',
        (e) => {
          if (e.target.closest('a[href*="plan_slot=evening"],button[type=submit]'))
            window.metrics.click = performance.now()
        },
        true,
      )
      new MutationObserver(() => {
        const node = document.querySelector('.study section input.ink-input:not([disabled])')
        if (!window.metrics.ready && node?.getClientRects().length) window.metrics.ready = performance.now()
        if (
          !window.metrics.empty &&
          document.querySelector('.study h2')?.textContent.includes('当前没有到期词')
        )
          window.metrics.empty = performance.now()
      }).observe(document, { subtree: true, childList: true })
    })
    async function login(email) {
      await page.goto(origin + route)
      await page.locator('input[type=email]').fill(email)
      await page.locator('input[type=password]').fill(process.env.REVIEW_TEST_PASSWORD)
      await page.locator('button[type=submit]').click()
    }
    const input = page.locator('.study input.ink-input')
    async function measure(label, source) {
      if (source) {
        await page.goto(origin + source)
        const a = page.locator('a[href="' + route + '"]').first()
        await a.waitFor()
        await page.waitForTimeout(250)
        await a.click()
      } else if (label === 'reload') await page.reload()
      else if (label !== 'login') await page.goto(origin + route)
      await input.waitFor()
      await page.waitForTimeout(450)
      const data = await page.evaluate(() => {
        const { ready, click = 0 } = window.metrics
        const resources = performance.getEntriesByType('resource')
        const api = resources
          .filter((e) => e.name.includes('/api/'))
          .map((e) => {
            const url = new URL(e.name)
            return [
              url.pathname + url.search,
              e.startTime - click,
              e.responseStart - click,
              e.responseEnd - click,
              e.encodedBodySize,
              e.decodedBodySize,
            ]
          })
        return {
          ready: ready - click,
          api,
          assets: resources
            .filter((e) => e.name.includes('/assets/'))
            .reduce((n, e) => n + e.transferSize, 0),
        }
      })
      console.log(
        fixture,
        label,
        JSON.stringify(data, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)),
      )
      const batch = data.api.filter(([name]) => name.startsWith(queue) && name.includes('limit=20'))
      assert.equal(batch.length, 1)
      assert.equal(await page.locator('.study > .coast-line span').first().innerText(), '1 / 20')
      assert.equal(await page.locator('h2.prompt').innerText(), '水1')
      assert.equal(new URL(page.url()).searchParams.get('plan_slot'), 'evening')
      assert.equal(new URL(page.url()).searchParams.get('plan_task'), 'words')
      assert.equal(new URL(page.url()).searchParams.get('limit'), '20')
      if (baseline) return
      assert.ok(data.api.filter(([name, start]) => name === '/api/v1/users/stats' && start >= 0).length <= 1)
      const loads = data.api.filter(
        ([name, start]) => start >= 0 && (name === study || name.startsWith(study + '?')),
      )
      assert.equal(loads.length, source ? 0 : 1)
      if (!source) {
        assert.ok(loads[0][0].includes('review=all'))
        assert.ok(loads[0][5] < 8000)
        assert.ok(batch[0][1] < loads[0][3] && loads[0][1] < batch[0][3], 'requests must overlap')
      }
      assert.ok(batch[0][5] < 15000)
      assert.ok(
        !data.api.some(
          ([name]) => name.includes('queue=review&limit=1&') || name.endsWith('queue=review&limit=1'),
        ),
      )
    }
    await login('one@example.test')
    await measure('login')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await measure('cold')
    if (!baseline) {
      assert.equal(headers.get('/words/review'), 'no-cache')
      const assets = [...headers].filter(([key]) => key.startsWith('/assets/index-'))
      assert.ok(assets.length >= 2)
      for (const [, value] of assets) assert.match(value, /immutable/)
    }
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: false })
    await measure('reload')
    for (let i = 0; i < 6; i++) await measure('refresh' + i)
    if (fixture === 'large' || fixture === 'medium') {
      for (const from of ['/study-plan', '/']) await measure(from, from)
      for (const path of [study, queue, '/api/v1/users/stats', '/api/v1/favorites']) {
        await cdp.send('Network.setExtraHTTPHeaders', { headers: { 'X-Review-Delay': path } })
        await measure('delay' + path)
      }
      await cdp.send('Network.setExtraHTTPHeaders', { headers: {} })
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 80,
        downloadThroughput: 625000,
        uploadThroughput: 300000,
      })
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
      await measure('limited-cold')
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: false })
      await measure('limited-warm')
      await measure('limited-click', '/study-plan')
      await cdp.send('Network.setExtraHTTPHeaders', { headers: { 'X-Review-Encoding': 'identity' } })
      await measure('limited-identity')
      await cdp.send('Network.setExtraHTTPHeaders', { headers: {} })
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      })
    }
    if (fixture !== 'large') return
    if (!baseline) {
      await page.goto(origin + route)
      await input.fill('み')
      await page.reload()
      await input.waitFor()
      assert.equal(await input.inputValue(), 'み')
      await input.fill('みず')
      await input.press('Enter')
      const rate = page.getByRole('button', { name: '熟悉', exact: true })
      await rate.waitFor()
      await page.reload()
      await rate.waitFor()
      await page.route(
        '**/api/v1/words/1/rate',
        async (route) => {
          await route.fetch()
          await route.abort()
        },
        { times: 1 },
      )
      await rate.click()
      await page.getByText('评级尚未确认', { exact: false }).waitFor()
      await rate.click()
      await input.waitFor()
      assert.equal(await page.locator('h2.prompt').innerText(), '山2')
      assert.equal(new URL(page.url()).searchParams.get('limit'), '19')
      await page.route('**/api/v1/study?review=*', (r) => r.fulfill({ status: 503, body: '{}' }), {
        times: 1,
      })
      await page.goto(origin + route)
      await page.getByText('重试同步').click()
      await input.waitFor()
      await page.route('**/api/v1/words/queue?*', (r) => r.fulfill({ status: 503, body: '{}' }), { times: 1 })
      await page.goto(origin + route)
      await page.getByRole('button', { name: '重试', exact: true }).click()
      await input.waitFor()
    }
    await page.evaluate(() => {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
    })
    await login('two@example.test')
    await page.getByText('当前没有到期词').waitFor()
    assert.equal(await input.count(), 0)
    await page.goto(origin + route)
    await page.getByText('当前没有到期词').waitFor()
    console.log(fixture, 'empty', await page.evaluate(() => window.metrics.empty))
    assert.equal(await input.count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    vite.httpServer.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
