const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const http = require('node:http')
const { chromium } = require('playwright')

async function run() {
  assert.match(process.env.LEARNER_API_URL || '', /^http:\/\/127\.0\.0\.1:\d+$/)
  const { createServer } = await import('vite')
  const web = http.createServer()
  const vite = await createServer({ server: { middlewareMode: true, hmr: { server: web } } })
  web.on('request', vite.middlewares)
  let browser
  try {
    await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + web.address().port
    if (process.env.CASE_MANUAL === '1') {
      const seconds = Number(process.env.CASE_SECONDS || 3600)
      assert.ok(Number.isInteger(seconds) && seconds > 0 && seconds <= 3600)
      console.log('Manual session (' + seconds + 's): ' + base + '/register?returnTo=%2Fstudy')
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
      return
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    console.log('Chrome', browser.version())
    const errors = []
    const register = async (id) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
      page.setDefaultTimeout(10000)
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(base + '/register?returnTo=%2Fstudy')
      const password = randomUUID() + 'Ab1'
      const inputs = page.locator('form input')
      for (const [i, v] of ['海辺', id + '@example.test', password, password].entries()) {
        await inputs.nth(i).fill(v)
      }
      await page.locator('form button[type=submit]').click()
      const root = page.locator('.study')
      const click = (name) => root.getByRole('button', { name, exact: true }).first().click()
      const has = (text) => root.getByText(text).first().waitFor({ timeout: 22000 })
      await has('七分進んだ時計')
      const token = await page.evaluate(() => localStorage.getItem('token'))
      const api = async (path, method = 'GET', data) => {
        const r = await page.request.fetch(base + '/api/' + path, {
          method,
          data,
          headers: { Authorization: 'Bearer ' + token, 'X-Study-Case': 'local' },
        })
        if (!r.ok()) throw Error(path + ' HTTP ' + r.status() + ' ' + (await r.text()))
        if (r.status() !== 204) return (await r.json()).data
      }
      const state = () => api('v1/study')
      assert.deepEqual((await state()).First, {})
      return { page, click, root, has, api, state }
    }
    await planPresets(register)
    await umbrella(await register('umbrella'))
    await bakery(await register('bakery'), base)
    await wordQueue(await register('queue'), base)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    web.close()
    await vite.close()
  }
}

async function planPresets(register) {
  for (const [name, minutes, returning] of [
    ['budget', 8, false],
    ['gap2', 8, false],
    ['gap3', 3, true],
    ['gap5', 3, true],
    ['empty5', 3, true],
    ['quiet', 8, false],
  ]) {
    const { page, api, state, click, has } = await register(name)
    assert.equal((await state()).Plan.First, true)
    await api('test/plan/' + name, 'POST')
    await page.reload()
    await has('七分進んだ時計')
    await click('今日')
    await has('今日 · ' + minutes + ' 分钟')
    const v = await state()
    assert.equal(v.Plan.Return, returning)
    assert.equal(v.Plan.First, false)
    if (name === 'empty5') {
      await has('今天可以收工了')
      await has('自选材料')
      assert.deepEqual(v.Plan.List || [], [])
    } else if (name === 'quiet') {
      await click('安静模式')
      await has('安静模式暂缓')
      assert.deepEqual((await state()).Plan.List, ['v32'])
      await click('开始学习')
      await page.getByLabel('输入答案').fill('かいさつぐち')
      await click('核对答案')
      await click('完成本组')
      await has('本轮小结')
      await click('今日')
      await has('今天可以收工了')
      const held = await state()
      assert.deepEqual(held.Plan.List || [], [])
      assert.equal(held.Plan.Held.commute, '安静模式暂缓')
      assert.deepEqual(held.Due.commute, v.Due.commute)
      await click('恢复声音')
      await has('开始学习')
      assert.equal((await state()).Plan.List[0], 'day0')
    } else {
      assert.deepEqual(v.Plan.List, returning ? ['v32', 'day0'] : ['v32', 'day0', 'exist', 'reply'])
      if (name === 'budget') {
        await click('3 分钟')
        await has('今日 · 3 分钟')
        assert.deepEqual((await state()).Plan.List, ['v32', 'day0'])
      }
    }
    await page.close()
  }
  console.log('planPresets C01 C03 F16 F17: 2/3/5 idle days, empty return, quiet hold')
}

async function umbrella({ page, click, root, has, state }) {
  await click('听力 · 由衣找到了吗？')
  await click('原速 · 切至 0.8 倍')
  await page.route('**/study/media.m4a', (route) => route.abort(), { times: 1 })
  await click('播放整条留言')
  await has('播放失败')
  const failed = await state()
  assert.deepEqual(failed.Heard, {})
  assert.deepEqual(failed.Aids, {})
  await click('0.8 倍 · 恢复原速')
  await click('播放整条留言')
  await has('已听完')
  await click('书店')
  await click('只交地点')
  await has('独立答对')
  const partial = await state()
  assert.deepEqual(Object.keys(partial.First), ['place1'])
  assert.equal(partial.Heard.time1, true)
  await click('逐句精听')
  await click('第 4 句')
  await click('原速 · 切至 0.8 倍')
  await click('播放')
  await has('已慢听')
  await click('返回盲听')
  await click('明天早上')
  await click('核对答案')
  await has('辅助答对')
  await page.reload()
  await has('伞在哪里 · 独立答对')
  await has('什么时候去拿 · 辅助答对')
  const saved = await state()
  assert.deepEqual(saved.First.place1, partial.First.place1)
  assert.ok(saved.First.time1.Aids.includes('实际慢听'))
  assert.equal(saved.History.length, 2)
  assert.ok(saved.History.every((a) => a.First && a.Formal && a.New))
  assert.deepEqual([saved.Due.place1.Day, saved.Due.time1.Day], ['2026-12-22', '2026-12-20'])
  await click('原速 · 切至 0.8 倍')
  await click('播放整条留言')
  await has('已慢听')
  await click('无声看稿 · 辅助')
  await has('私の傘も見つかったよ')
  await page.reload()
  await has('伞在哪里 · 独立答对')
  const later = await state()
  assert.deepEqual(later.First, saved.First)
  assert.deepEqual(later.Due, saved.Due)
  await click('成果')
  await root.getByRole('heading', { name: '1 / 2', exact: true }).waitFor()
  console.log('umbrella G03 G04 G05: 1/2, 2026-12-22 + 2026-12-20')
}

async function bakery({ page, click, has, state, api, root }, base) {
  await click('听力 · 由衣找到了吗？')
  await click('播放整条留言')
  await has('已听完')
  await click('车站')
  await click('今天晚上')
  await click('核对答案')
  await has('重听漏掉的句子 · 第 2 句')
  await click('回顾')
  await has('优先复核 2 项')
  await click('提前加练 · 红提包 · 仅地点')
  await click('播放')
  await has('已听完')
  await click('3　面包店')
  await click('核对答案')
  await has('独立答对')
  const before = await state()
  assert.equal(before.First.voice1.Early, true)
  assert.equal(before.First.voice1.Formal, false)
  assert.equal(before.Due.place1.ResolvedBy, 'voice1')
  assert.equal(before.Due.place1.Weak, '')
  assert.equal(before.Due.time1.Weak, 'time1')
  assert.equal(before.Due.place1.Day, '2026-12-20')
  await api('test/next', 'POST')
  await page.goto(base + '/study?view=today')
  await has('今天可以收工了')
  await has('待新题')
  await click('自选材料')
  await has('普通复习')
  await click('回顾')
  await has('到期 2 项 · 优先复核 1 项')
  const location = root.locator('section').filter({ hasText: '已通过换题验证' })
  await location.getByRole('button', { name: '原题回练' }).click()
  await click('书店')
  await click('确认改选')
  await has('首次答错，已纠正')
  await page.reload()
  await has('首次答错，已纠正')
  const after = await state()
  assert.deepEqual(after.First, before.First)
  assert.deepEqual(after.Due, before.Due)
  assert.equal(after.History.filter((a) => a.Formal).length, 2)
  assert.equal(after.Plan.Held.place1, '待新题')
  assert.equal(after.Last.place1.Formal, false)
  console.log('bakery F05 F07 F10: no promotion or reopened priority')
}

async function wordQueue({ page, api, click, has, state }, base) {
  await api('test/due', 'POST')
  const today = new Date().toISOString().slice(0, 10)
  const task = {
    id: 'words',
    title: '复习1个单词',
    description: '检票口',
    path: '/words/review?level=N5',
    minutes: 10,
    review_target: 1,
  }
  await api('v1/study-plan', 'PUT', {
    title: '早间复习',
    timezone: 'UTC',
    start_date: today,
    end_date: today,
    time: '09:00',
    duration_minutes: 10,
    reminder_minutes: 5,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    words: 1,
    grammar: 1,
    reading: 1,
    speaking: 0,
    writing: 0,
    translation: 0,
    time_slots: [
      { id: 'morning', title: '早间', time: '09:00', duration_minutes: 10, tasks: [task] },
    ],
  })
  const progress = async () => (await api('v1/study-plan/today')).slots[0].tasks[0]
  await click('单词')
  await click('改札口')
  await click('拼读')
  await page.getByLabel('输入答案').fill('かいさつくち')
  await click('核对答案')
  await has('く → ぐ')
  await api('test/next', 'POST')
  await page.goto(base + '/')
  const main = page.locator('a[href="/study?view=item&id=gateRead0"]')
  await main.waitFor()
  const slot = page.getByLabel('完成早间：复习1个单词')
  await slot.waitFor({ state: 'attached' })
  assert.equal(await slot.count(), 1)
  assert.equal(await main.count(), 1)
  assert.equal(await slot.isChecked(), false)
  const queue = '/words/review?level=N5&queue=review&plan_slot=morning&plan_task=words&limit=1'
  const taskLink = page.locator('li').filter({ has: slot }).getByRole('link')
  assert.equal(await taskLink.count(), 1)
  assert.equal(await taskLink.getAttribute('href'), queue)
  const cards = await api('v1/words/queue?level=N5&queue=review&limit=1')
  assert.deepEqual(cards.map((card) => card.word.kanji_form), ['改札口'])
  await taskLink.click()
  const link = page.getByRole('link', { name: '先练拼读 · 返回后评级' })
  await link.waitFor()
  assert.equal(await link.count(), 1)
  assert.equal(await link.getAttribute('href'), '/study?view=item&id=gateRead0')
  await link.click()
  await page.getByLabel('输入答案').fill('かいさつぐち')
  await click('核对答案')
  await has('独立答对')
  assert.equal((await state()).First.gateRead0.Target, 'v32')
  const planned = await progress()
  assert.equal(planned.completed, false)
  assert.equal(planned.word_review.completed, 0)
  assert.equal(planned.word_review.due_remaining, 1)
  await page.goto(base + queue)
  const input = page.getByPlaceholder('输入假名...')
  await input.fill('かいさつぐち')
  assert.equal(await input.inputValue(), 'かいさつぐち')
  await input.press('Enter')
  const keys = []
  await page.route('**/api/v1/words/1/rate', async (route) => {
    keys.push(route.request().postDataJSON().request_id)
    if (keys.length === 1) await route.abort()
    else if (keys.length === 2) {
      const r = await route.fetch()
      assert.equal(r.status(), 200)
      await route.abort()
    } else await route.continue()
  })
  const rate = page.getByRole('button', { name: '有印象', exact: true })
  await rate.click()
  const alert = page.getByRole('alert').first()
  await alert.waitFor()
  assert.equal((await progress()).word_review.completed, 0)
  // After a correct reading the old queue shows the reverse of this card.
  await page.getByText('かいさつぐち', { exact: true }).first().waitFor()
  assert.equal(await rate.isEnabled(), true)
  const lost = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/words/1/rate'))
  await rate.click()
  await lost
  await alert.waitFor()
  assert.equal((await progress()).word_review.completed, 1)
  const retry = page.waitForResponse((r) => r.url().endsWith('/words/1/rate'))
  await rate.click()
  assert.equal((await retry).status(), 200)
  assert.ok(keys[0] && keys.length === 3 && new Set(keys).size === 1)
  const done = await progress()
  assert.equal(done.word_review.completed, 1)
  assert.equal(done.completed, true)
  assert.equal(done.completion_reason, 'word_review_goal')
  console.log('wordQueue B12: 0 after spelling, 0 after offline, 1 after lost response + retry')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
