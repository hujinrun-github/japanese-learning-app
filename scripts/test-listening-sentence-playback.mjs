// Run against the learner dev server with an existing Playwright installation (NODE_PATH).
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { chromium, expect } = createRequire(import.meta.url)('playwright/test')
const baseURL = process.env.LEARNER_URL || 'http://127.0.0.1:35189'
const sampleRate = 8000
const sampleCount = 8 * sampleRate
const wave = Buffer.alloc(44 + sampleCount * 2)
wave.write('RIFF', 0)
wave.writeUInt32LE(wave.length - 8, 4)
wave.write('WAVEfmt ', 8)
wave.writeUInt32LE(16, 16)
wave.writeUInt16LE(1, 20)
wave.writeUInt16LE(1, 22)
wave.writeUInt32LE(sampleRate, 24)
wave.writeUInt32LE(sampleRate * 2, 28)
wave.writeUInt16LE(2, 32)
wave.writeUInt16LE(16, 34)
wave.write('data', 36)
wave.writeUInt32LE(sampleCount * 2, 40)
for (let i = 0; i < sampleCount; i++) wave.writeInt16LE(Math.round(900 * Math.sin(i * 2 * Math.PI * 330 / sampleRate)), 44 + i * 2)

const session = {
  lesson: {
    id: 17, title: '逐句播放测试', jlpt_level: 'N5', audio_url: '/audio/listening-pause-test.wav',
    sentences: [
      { index: 0, start_ms: 400, end_ms: 2800, tokens: [{ surface: 'こんにちは。' }] },
      { index: 1, start_ms: 3200, end_ms: 5600, tokens: [{ surface: 'お元気ですか。' }] },
      { index: 2, start_ms: 6000, end_ms: 8000, tokens: [{ surface: 'また明日。' }] },
    ],
  },
  questions: [], attempts: [], training_ready: false, audio_source: 'synthetic',
  progress: { stage: 'intensive', sentence_index: 0, position_ms: 0, bookmarks: [], due_at: null, review_step: 0, completed_count: 0, cycle: 1 },
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
})
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const savedPositions = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.addInitScript(() => {
      localStorage.setItem('preferred_language', 'zh')
      localStorage.setItem('token', 'listening-test-fixture')
      localStorage.setItem('user', JSON.stringify({ id: 1, name: '测试' }))
    })
    await page.route('**/audio/listening-pause-test.wav', route => {
      const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? '')
      const headers = { 'accept-ranges': 'bytes' }
      if (!range) return route.fulfill({ headers, contentType: 'audio/wav', body: wave })
      const start = Number(range[1])
      const end = range[2] ? Math.min(Number(range[2]), wave.length - 1) : wave.length - 1
      if (start > end) return route.fulfill({ status: 416, headers: { 'content-range': `bytes */${wave.length}` } })
      return route.fulfill({
        status: 206, contentType: 'audio/wav', body: wave.subarray(start, end + 1),
        headers: { ...headers, 'content-range': `bytes ${start}-${end}/${wave.length}` },
      })
    })
    await page.route('**/api/v1/**', async route => {
      const path = new URL(route.request().url()).pathname
      let data
      switch (path) {
        case '/api/v1/listening/materials/17': data = session; break
        case '/api/v1/listening/materials/17/knowledge-links': data = {}; break
        case '/api/v1/listening/materials/17/progress': {
          const progress = route.request().postDataJSON()
          savedPositions.push(progress.position_ms)
          data = { ...session.progress, ...progress }
          break
        }
        case '/api/v1/favorites': data = []; break
        default: throw new Error(`Unexpected API request: ${path}`)
      }
      await route.fulfill({ json: { data } })
    })

    await page.goto(`${baseURL}/listening/17`)
    await expect(page).toHaveTitle('日本語学習')
    await expect(page.getByRole('heading', { name: '逐句突破' })).toBeVisible()
    const media = page.locator('audio')
    const time = () => media.evaluate(audio => audio.currentTime)
    const paused = () => media.evaluate(audio => audio.paused)
    const first = page.locator('#listening-sentence-0')
    const second = page.locator('#listening-sentence-1')
    const third = page.locator('#listening-sentence-2')

    await first.getByRole('button', { name: '播放这句' }).click()
    await expect.poll(time).toBeGreaterThan(0.7)
    await first.getByRole('button', { name: '暂停这句' }).click({ timeout: 2000 })
    await expect.poll(paused).toBe(true)
    const checkpoint = await time()
    assert.ok(checkpoint > 0.7 && checkpoint < 2.8)
    await expect.poll(() => savedPositions.at(-1)).toBeGreaterThanOrEqual(Math.round(checkpoint * 1000) - 15)
    await expect(first.getByRole('button', { name: '继续播放' })).toBeVisible()
    if (process.env.LISTENING_EVIDENCE_DIR) {
      await first.evaluate(card => card.scrollIntoView({ block: 'center' }))
      await first.screenshot({ path: `${process.env.LISTENING_EVIDENCE_DIR}/sentence-paused-${width}.png` })
    }
    await first.getByRole('button', { name: '继续播放' }).click()
    await expect.poll(time).toBeGreaterThan(checkpoint)
    await expect.poll(paused).toBe(true)
    assert.ok(Math.abs(await time() - 2.8) < 0.05)
    await expect(first.getByRole('button', { name: '播放这句' })).toBeVisible()

    await second.getByRole('button', { name: '0.75× 慢听' }).click()
    await expect.poll(time).toBeGreaterThan(3.3)
    assert.equal(await media.evaluate(audio => audio.playbackRate), 0.75)
    await second.getByRole('button', { name: '暂停慢听' }).click()
    const slowCheckpoint = await time()
    await expect(second.getByRole('button', { name: '继续慢听' })).toBeVisible()
    await second.getByRole('button', { name: '继续慢听' }).click()
    await expect.poll(time).toBeGreaterThan(slowCheckpoint)
    assert.equal(await media.evaluate(audio => audio.playbackRate), 0.75)

    await media.evaluate(audio => audio.pause())
    await expect(second.getByRole('button', { name: '继续慢听' })).toBeVisible()
    await third.getByRole('button', { name: '播放这句' }).click()
    await expect.poll(time).toBeGreaterThan(6)
    await expect(second.getByRole('button', { name: '0.75× 慢听' })).toBeVisible()
    await page.getByRole('button', { name: '播放整段' }).click()
    await expect.poll(time).toBeLessThan(3)
    await expect(third.getByRole('button', { name: '播放这句' })).toBeVisible()

    await third.getByRole('button', { name: '播放这句' }).click()
    const loop = page.getByRole('button', { name: '单句循环' })
    await loop.click()
    await expect(loop).toHaveAttribute('aria-pressed', 'true')
    await media.evaluate(audio => { audio.currentTime = 7.9 })
    await expect.poll(time).toBeLessThan(6.9)
    await expect.poll(paused).toBe(false)
    await third.getByRole('button', { name: '暂停这句' }).click()
    await media.evaluate(audio => { audio.currentTime = 1.4 })
    await expect(third.getByRole('button', { name: '播放这句' })).toBeVisible()
    await expect(loop).toHaveAttribute('aria-pressed', 'false')

    assert.deepEqual(errors, [])
    await expect(page.locator('vite-error-overlay')).toHaveCount(0)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    console.log(`PASS ${width}px: 暂停并保存断点、原位继续、句末停止、慢听、原生暂停、切句、整段播放、句末循环和拖动进度条`)
    await page.close()
  }
} finally {
  await browser.close()
}
