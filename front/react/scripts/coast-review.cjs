const assert = require('node:assert/strict')
module.exports = async ({
  browser,
  base,
  panel,
  launch,
  getPage,
  login,
  go,
  api,
  state,
  work,
  wait,
  button,
  click,
  has,
  shot,
  dump,
  body,
  errors,
  env,
}) => {
  let page = getPage(),
    password
  const results = [],
    list = env.COAST_RECHECK.split(',')
  const view = async (n) => {
    await wait(180)
    await shot(n)
  }
  const check = async (name, fn) => {
    if (!list.includes('all') && !list.includes(name)) return
    page = await launch()
    console.log('RUN', name)
    try {
      password = await login(true, '/', name + '@example.test')
      await has('开始练习')
      await setup('today')
      const data = await fn()
      assert.deepEqual(errors, [])
      results.push({ name, passed: true, data })
    } catch (e) {
      console.log(
        'FAIL',
        name,
        e.message.replace(/token=[^\s&#]+/g, 'token=***').slice(0, 320),
        (await body().catch(() => '')).replace(/\s+/g, ' ').slice(0, 280),
      )
      await shot(name + '-failure').catch(() => {})
      results.push({ name, passed: false })
    }
    errors.length = 0
    if (list.includes('all') || name !== list.at(-1)) await page.context().close()
    dump('recheck', results)
  }
  const goTo = async (url, match) => {
    await go(url)
    await has(match)
  }
  const submit = async (id, op = 'done') => {
    for (let i = 0; i < 40; i++) {
      const w = await work(id)
      if (w?.Step === op) return w
      await wait(100)
    }
    throw Error('not saved ' + id)
  }
  const setup = (kind) =>
    page.evaluate(async (kind) => {
      const res = await fetch('/api/test/setup/' + kind, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + localStorage.getItem('token') },
      })
      if (!res.ok) throw Error('fixture ' + kind)
      return res.json()
    }, kind)
  const changePlan = async (tasks) => {
    const d = new Date().toISOString().slice(0, 10)
    const plan = {
      title: '分时练习',
      timezone: 'UTC',
      start_date: d,
      end_date: d,
      time: '09:00',
      duration_minutes: 30,
      reminder_minutes: 5,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      words: 2,
      grammar: 1,
      reading: 1,
      speaking: 0,
      writing: 0,
      translation: 0,
      time_slots: tasks.map((ts, i) => ({
        id: i ? 'late' : 'early',
        title: i ? '晚间' : '早间',
        time: i ? '21:00' : '09:00',
        duration_minutes: 60,
        tasks: ts,
      })),
    }
    const status = await page.evaluate(
      async (data) =>
        (
          await fetch('/api/v1/study-plan', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + localStorage.getItem('token'),
            },
            body: JSON.stringify(data),
          })
        ).status,
      plan,
    )
    assert.equal(status, 200)
  }
  const link = (target) => page.locator('a:visible[href*="' + target + '"]').first()
  await check('plan', async () => {
    assert(!(await body()).includes('创建工作日 N2 计划'))
    await goTo('/study-plan', '学习计划')
    const input = page.locator('form input[type=text],form input:not([type])').first()
    assert((await input.inputValue()).includes('N5'))
    assert(!(await api('study-plan')).plan)
    await view('n5-plan')
    await click('应用 N2 工作日模板')
    assert((await input.inputValue()).includes('N2'))
    assert(!(await api('study-plan')).plan)
    await view('optional-n2')
  })
  await check('night', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await goTo('/settings', '外观')
    await click('月夜')
    await wait(300)
    await goTo('/lesson/2#sentence-1', '第 2 句 · 摘录')
    await view('night')
    const paper = await page.evaluate(() =>
      getComputedStyle(document.querySelector('[class*="_reader_"]'))
        .getPropertyValue('--reading-paper')
        .trim(),
    )
    assert.equal(paper, '#1c3548')
    assert(!/\p{Extended_Pictographic}/u.test(await body()))
  })
  await check('media', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await goTo('/listening/1?sentence=1', '音频无法加载')
    await view('no-audio')
    assert.equal(await page.locator('audio:visible').count(), 0)
    assert.equal(
      await page
        .getByRole('button', { name: /播放|慢听|循环/ })
        .and(page.locator(':enabled'))
        .count(),
      0,
    )
    await click('重试音频')
    await has('音频无法加载')
    await page.getByRole('link', { name: '学习本篇原文' }).click()
    assert(new URL(page.url()).hash === '#sentence-1')
    await has('第 2 句 · 摘录')
    assert(!(await work('listening:1:1'))?.First.First)
  })
  await check('admin', async () => {
    await go('/words', panel)
    await page.locator('form input').fill(env.COAST_KEY)
    await click('Login')
    await has('60 words')
    await view('admin-day')
    const fg = await page
      .getByPlaceholder('Search kanji, reading, meaning...')
      .evaluate((el) => getComputedStyle(el, '::placeholder').color)
    assert.equal(fg, 'rgb(80, 106, 109)')
    assert(!/[勘误月夜]/.test(await page.locator('nav').innerText()))
    await click('Switch appearance')
    await view('admin-night')
  })
  await check('proof', async () => {
    for (const i of [1, 2]) {
      await goTo('/lesson/' + i, '泛读')
      await click('收起原文，回想大意')
      await click(i === 1 ? '八時半' : '二年生')
      await click('提交理解，找证据')
      await has('核对证据')
      assert(!/首答|已纠正|正确答案|证据 · 第|辅助答对|独立答对/.test(await body()))
      assert.equal(await page.locator('button[lang=ja][aria-pressed=true]').count(), 0)
      await view('proof' + i)
    }
  })
  await check('grammar', async () => {
    const noLeak = async () => {
      const text = await body()
      assert(!text.includes('〜は〜です') && !text.includes('〜が好きです／嫌いです'), text.slice(0, 110))
    }
    await noLeak()
    await page.locator('.coast-hero a').click()
    await has('私___学生です。')
    await noLeak()
    await view('unseen-grammar')
    await page.locator('#quiz input[type=text]').fill('は')
    await click('换个语境')
    await page.locator('#quiz input[type=radio]').nth(1).check()
    await click('提交答案')
    const first = await submit('grammar:1:1')
    assert(first.First.Formal && first.First.Correct && !first.First.Aids)
    await goTo('/grammar?level=N5', '表达喜好')
    await noLeak()
    await page.getByText('表达喜好', { exact: true }).first().click()
    await has('语境 1')
    await noLeak()
    await click('查看接续、用法与例句')
    await has('〜が好きです／嫌いです')
    await page.reload()
    await has('语境 1')
    await noLeak()
    await page.locator('#quiz input[type=text]').fill('が')
    await click('换个语境')
    await page.locator('#quiz input[type=radio]').nth(2).check()
    await click('提交答案')
    const aided = await submit('grammar:2:3')
    assert(aided.First.Aids?.length && aided.First.Formal && aided.First.Correct)
    await submit('grammar:2:4')
    await goTo('/study?view=stats', '2 / 4')
    await view('grammar-ratio')
    return Object.fromEntries(Object.entries((await state()).Practice).map(([k, w]) => [k, w.First]))
  })
  await check('invalid', async () => {
    await goTo('/unknown?q=home', '未找到此页面')
    assert(page.url().endsWith('/unknown?q=home'))
    await view('unknown')
    await page.getByRole('link', { name: '返回今日' }).click()
    await has('开始练习')
    await goTo('/words/review?level=all', '当前没有到期词')
    assert(!/\ball\b|0\s*\/\s*0/.test(await body()))
    await click('学新词')
    await has('六项能力')
  })
  await check('pending', async () => {
    const pending = '/study?view=pending'
    await goTo(pending, '没有未结束的练习')
    await view('pending-empty')
    await page.getByText('自选材料', { exact: true }).click()
    await has('选材与资料')
    await goTo('/words/review?word_id=1', '拼读')
    await page.getByLabel('输入答案').fill('み')
    await submit('word:1:3', 'draft')
    await goTo(pending, '保留草稿')
    await view('pending-draft')
    await page.getByText('继续草稿', { exact: true }).click()
    await has('六项能力')
    assert.equal(await page.getByLabel('输入答案').inputValue(), 'み')
    await goTo('/study?view=course', '海边之约')
    await click(/继续本课/)
    await page.waitForURL(/view=item/)
    const current = (await state()).Current
    assert(current)
    await goTo(pending, '继续上轮')
    await view('pending-run')
    await click('继续上轮')
    await page.waitForURL(/view=item/)
    assert.equal((await state()).Current, current)
    await goTo(pending, '结束本轮')
    await click('结束本轮')
    await has('本轮小结')
    const s = await state()
    assert(!s.Current && !s.First?.[current] && !s.Finished.module0)
    assert.equal(s.Practice['word:1:3'].Draft, 'み')
  })
  await check('recommend', async () => {
    await goTo('/listening?level=N5', '私の一日')
    await has('原音轨缺失')
    const panel = page.locator('section[aria-label="今日听力建议"]')
    assert(!(await panel.innerText()).includes('私の一日'))
    await view('listening-catalog')
  })
  await check('reset', async () => {
    const expired = await setup('expired'),
      valid = await setup('reset')
    const pw = 'Test-' + require('node:crypto').randomUUID()
    await page.evaluate(() => localStorage.clear())
    await go('/reset-password')
    await page.waitForURL('**/forgot-password')
    await has('重置链接不完整')
    await view('reset-missing')
    for (const key of [expired, valid]) {
      // Client-side navigation keeps the throwaway token out of all HTTP access logs.
      await page.evaluate((key) => {
        history.pushState({}, '', '/reset-password?' + new URLSearchParams({ token: key }))
        dispatchEvent(new PopStateEvent('popstate'))
      }, key)
      await has('设置新密码')
      await page.locator('#new-password').fill(pw)
      await page.locator('#confirm-password').fill(pw)
      await click('重置密码')
      if (key === expired) {
        await page.locator('[role=alert]').waitFor()
        await has('链接已过期或无效')
        await view('reset-expired')
        await link('/login').click()
        await page.waitForURL('**/login')
      } else {
        await has('密码重置成功')
        await view('reset-valid')
        await page.getByText('前往登录页').click()
        await page.locator('form input[type=email]').fill('reset@example.test')
        await page.locator('form input[type=password]').fill(pw)
        await page.locator('form button[type=submit]').click()
        await has('开始练习')
      }
    }
    return ['no token → forgot', 'expired → login', 'valid → login succeeded']
  })
  await check('conflict', async () => {
    await setup('due')
    const task = {
      id: 'words',
      title: '单词复习',
      description: '日常',
      path: '/words/review?level=N5',
      minutes: 10,
      review_target: 1,
    }
    await changePlan([[task], [{ ...task, review_target: 2 }]])
    await goTo('/words/review?word_id=1&plan_slot=early&plan_task=words', '六项能力')
    await page.getByLabel('输入答案').fill('み')
    await submit('word:1:3', 'draft')
    const first = []
    for (const [url, width] of [
      ['/', 1360],
      ['/study?view=today', 390],
    ]) {
      await page.setViewportSize({ width, height: 844 })
      await goTo(url, '继续练习')
      if (width === 390) await page.locator('.coast-dock a').first().click()
      await has('晚间')
      first.push(await page.locator('.coast-hero').innerText())
      const url2 = await page.locator('.coast-hero a').getAttribute('href')
      assert(url2.includes('word_id=1') && url2.includes('plan_slot=early'))
      await view('same-plan-' + width)
    }
    assert.equal(first[0], first[1])
    const prior = await api('study-plan/today')
    assert(prior.slots.every((s) => !s.tasks[0].completed))
    await page.locator('.coast-hero a').click()
    await has('六项能力')
    assert.equal(await page.getByLabel('输入答案').inputValue(), 'み')
    await page.getByLabel('输入答案').fill('みず')
    await click('核对答案')
    await submit('word:1:3')
    await click('熟悉')
    await has('本轮已完成')
    const after = await api('study-plan/today')
    const completed = after.slots.map((s) => s.tasks[0].completed)
    assert.deepEqual(completed, [true, false])
    return { first, completed }
  })
  for (const gap of [2, 3, 5])
    await check('gap' + gap, async () => {
      await setup('today')
      await goTo('/', '3 分钟')
      await click('8 分钟')
      await wait(300)
      await click('3 分钟')
      await wait(300)
      await goTo('/words/review?word_id=1', '六项能力')
      await page.getByLabel('输入答案').fill('やま')
      await click('核对答案')
      await submit('word:1:3')
      await setup('gap' + gap)
      await goTo('/', '开始练习')
      const s = await state()
      assert.equal(s.Plan.Return, gap >= 3)
      if (gap >= 3) assert.equal(s.Prefs.Minutes, 3)
      assert((await page.locator('.coast-hero').innerText()).includes('水'))
      await view('gap' + gap)
      await click('安静模式')
      await has('恢复声音')
      await click('休息一天')
      await has('今天休息')
      await click('取消休息')
      await has('开始练习')
      await page.request.post(base + '/api/test/next')
      await page.reload()
      await has('安静模式')
      assert.equal((await state()).Prefs.Quiet, false)
      await setup('today')
      return { gap, minutes: s.Prefs.Minutes, returning: s.Plan.Return }
    })
  await check('source', async () => {
    await goTo('/study?view=source&id=r01', '七分進んだ時計')
    const lines = page.locator('.article .sentence')
    await lines.nth(1).waitFor()
    assert.equal(await lines.nth(1).getAttribute('aria-pressed'), 'true')
    assert.equal((await state()).Books[0].Sentence, 1)
    await view('source-line')
    const sentence = await lines.nth(1).innerText()
    await page.reload()
    await lines.nth(1).waitFor()
    assert.equal(await lines.nth(1).innerText(), sentence)
    await page.locator('.coast-focus a').first().click()
    await has('学习成果')
    assert.equal(new URL(page.url()).searchParams.get('view'), 'review')
    return { sentence }
  })
  await check('review', async () => {
    await setup('today')
    for (const [id, reading] of [
      [7, 'がっこう'],
      [50, 'おんがく'],
    ]) {
      await goTo('/words/review?word_id=' + id, '六项能力')
      await page.getByLabel('输入答案').fill('やま')
      await click('核对答案')
      await submit('word:' + id + ':3')
    }
    await setup('day2')
    for (const [id, reading] of [
      [7, 'がっこう'],
      [50, 'おんがく'],
    ]) {
      await goTo('/study?view=review', '我的材料')
      await link('word_id=' + id).click()
      await has('查看记录')
      const key = 'word:' + id + ':3'
      const before = await work(key)
      assert((await body()).includes(reading))
      await view('history-word-' + id)
      await click('遮答重做')
      await submit(key, 'retry')
      await page.reload()
      await has('原题回练')
      assert(!(await body()).includes(reading) && !(await body()).includes('やま'))
      assert.equal((await work(key)).Due, before.Due)
      await view('retry-word-' + id)
      await page.getByText('暂时跳过', { exact: true }).click()
      await has('我的材料')
      await link('word_id=' + id).click()
      await has('原题回练')
      await page.getByLabel('输入答案').fill(reading)
      await click('核对答案')
      const after = await submit(key)
      assert.deepEqual(after.First, before.First)
      assert(!after.Last.Formal && !after.Last.New && after.Last.Correct)
      await page.locator('.coast-focus a').first().click()
      await has('我的材料')
    }
    const data = (await state()).Practice
    await setup('today')
    return data
  })

  const signin = async (p, name) => {
    const fields = p.locator('form input')
    await fields.nth(0).fill(name + '@example.test')
    await fields.nth(1).fill(password)
    await p.locator('form button[type=submit]').click()
    await p.locator('.coast').waitFor()
  }
  const another = async (name, path) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const p = await ctx.newPage()
    p.setDefaultTimeout(5500)
    await p.goto(base + path)
    await signin(p, name)
    return p
  }
  await check('singlehint', async () => {
    await goTo('/grammar/1?quiz=1', '私___学生です。')
    await click('只看本题提示')
    await has('已用辅助')
    const next = await another('singlehint', '/grammar/1?quiz=1')
    await next.getByText(/已用辅助/).waitFor()
    assert(!(await next.locator('body').innerText()).includes('〜は〜です'))
    await next.context().close()
    await page.reload()
    await has('已用辅助')
    await page.locator('#quiz input[type=text]').fill('は')
    await click('换个语境')
    assert(!(await body()).includes('已用辅助'))
    await page.locator('#quiz input[type=radio]').nth(1).check()
    await click('提交答案')
    const a = await submit('grammar:1:1'),
      b = await submit('grammar:1:2')
    assert(a.First.Aids?.length && a.First.Formal && a.First.Correct && !b.First.Aids && b.First.Correct)
    await goTo('/study?view=stats', '1 / 2')
    await view('one-hint')
    return [a.First, b.First]
  })
  await check('midnight', async () => {
    const path = '/words/review?word_id=4&form=3'
    await goTo(path, '六项能力')
    await page.getByLabel('输入答案').fill('にほんご')
    await submit('word:4:3', 'draft')
    const other = await another('midnight', path)
    try {
      const ctl = other.getByText('核对答案', { exact: true })
      await ctl.waitFor()
      assert.equal(await other.getByLabel('输入答案').inputValue(), 'にほんご')
      const keys = []
      await page.route('**/api/v1/study', async (r) => {
        if (r.request().method() === 'POST' && r.request().postDataJSON().Mode === 'answer') {
          keys.push(r.request().postDataJSON().Key)
          if (keys.length === 1) {
            assert((await r.fetch()).ok())
            return r.abort()
          }
        }
        return r.continue()
      })
      await click('核对答案')
      await has('同步中断')
      await setup('day2')
      await click('重试同步')
      await has('查看记录')
      assert(keys.length === 2 && new Set(keys).size === 1)
      await ctl.click()
      await other.locator('[role=alert]').first().waitFor()
      await page.reload()
      await has('查看记录')
      const s = await state(),
        history = s.History.filter((a) => a.ID === 'word:4:3')
      assert.equal(history.length, 1)
      assert(history[0].First && history[0].Day === '2026-12-19' && s.Day === '2026-12-20')
      await view('midnight')
      return { day: s.Day, history, requests: keys.length, unique: new Set(keys).size }
    } finally {
      await other.context().close()
      await setup('today')
    }
  })
  const material = async (title, content) => {
    await api('translation/sources', { title, source_type: 'manual', content })
    await goTo('/translation', title)
    await page.getByText(title, { exact: true }).click()
    await has('保存初译')
    const id = new URL(page.url()).searchParams.get('source_id')
    return (await api('translation/sentences?source_id=' + id))[0]
  }
  await check('history', async () => {
    const rows = []
    for (const [topic, text] of [
      ['weekend', '日曜日に公園に行きました。友達に会いました。'],
      ['favorite-place', '図書館は静かです。そこで本を読むのが好きです。'],
    ]) {
      const key = 'writing:' + topic + ':essay',
        url = '/writing/practice?topic_id=' + topic + '&type=essay'
      await goTo(url, '初稿 · 先独立表达')
      assert(!(await body()).includes('范例片段'))
      if (topic === 'favorite-place') {
        await click('查看写前提示')
        await has('已使用写前提示')
      }
      const input = page.locator('#writing-answer')
      await input.fill(text)
      await click('保存初稿，开始修改')
      await has('范例片段')
      await view('revise-' + topic)
      const final = topic === 'weekend' ? text + '楽しかったです。' : text
      if (final !== text) await input.fill(final)
      await click('提交定稿')
      const w = await submit(key)
      assert.equal(w.Original, text)
      assert.equal(w.First.Answer, final)
      assert.equal(w.Aid === '写前提示', topic === 'favorite-place')
      assert(!w.First.Formal)
      await page.reload()
      await has('首答')
      await page
        .locator('button[aria-expanded=false]')
        .filter({ hasText: /记录|历史/ })
        .first()
        .click()
      await link('topic_id=' + topic).click()
      await has('首答')
      assert((await body()).includes(final))
      await view('history-' + topic)
      rows.push({ topic, original: w.Original, first: w.First, aid: w.Aid })
    }
    return rows
  })
  await check('filters', async () => {
    const s = await material('车站换乘', '駅で電車を降りてください。')
    const url = '/translation/practice?mode=free&sentence_id=' + s.id
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 })
      await goTo('/study?view=words', '车站里的三个词')
      const cells = page.locator('.cells').first()
      await cells.scrollIntoViewIfNeeded()
      assert.equal(
        await cells.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
        2,
      )
      await view('abilities-' + width)
      await goTo(url, '保存初译')
      const t = page.locator('textarea').first()
      await t.fill('请在车站下车')
      await click('查语法')
      await has('语法学习')
      const last = page.locator('button[class*="_filterBtn_"]').last()
      await last.focus()
      await page.keyboard.press('Enter')
      assert.equal(await last.getAttribute('aria-pressed'), 'true')
      const bounds = await last.boundingBox()
      assert(bounds.x >= 0 && bounds.x + bounds.width <= width + 1)
      await view('filter-' + width)
      await click(/返回翻译|返回原题|返回本题/)
      await has('保存初译')
      assert.equal(await t.inputValue(), '请在车站下车')
      assert.equal(await page.evaluate(() => document.activeElement.textContent), '查语法')
    }
    return { id: s.id }
  })
  await check('links', async () => {
    const s = await material('図書館の案内', 'この図書館では食事ができません。')
    const path = '/translation/practice?mode=free&sentence_id=' + s.id
    await goTo(path, '保存初译')
    await page.locator('textarea').first().fill('本馆不可')
    await submit('translation:' + s.id + ':jp2cn', 'draft')
    const results = []
    for (const [url, name] of [
      ['/lesson/2#sentence-0', '第 1 句 · 摘录'],
      ['/study?view=deep&id=01', '第 2 句'],
      ['/study?view=source&id=r01', '七分進んだ時計'],
      ['/translation/practice/grammar/1?mode=free', '介绍自己'],
      [path, s.source_text],
      ['/study?view=item&id=unknown', '材料不存在'],
      ['/unknown?q=home', '未找到此页面'],
    ]) {
      console.log('link', url)
      const checkTarget = async () => {
        await has(name)
        if (url.includes('source&id=')) {
          assert.equal((await state()).Books[0].Sentence, 1)
          assert.equal(await page.locator('.article .sentence').nth(1).getAttribute('aria-pressed'), 'true')
        } else assert.equal(page.url(), base + url)
        if (url === path) assert.equal(await page.locator('textarea').first().inputValue(), '本馆不可')
        if (url.startsWith('/unknown')) assert((await page.title()).includes('未找到此页面'))
      }
      await go(url)
      await checkTarget()
      await page.reload()
      await checkTarget()
      await goTo('/settings', '外观')
      await page.goBack()
      await checkTarget()
      await page.goForward()
      await has('外观')
      await page.route('**/api/v1/study', (r) => r.fulfill({ status: 401, body: '{}' }), { times: 1 })
      await go(url)
      await page.waitForURL('**/login**')
      const target = new URL(page.url()).searchParams.get('returnTo')
      if (!url.includes('source&id=')) assert.equal(target, url)
      await signin(page, 'links')
      await checkTarget()
      await view('link-' + (results.length + 1))
      results.push({ url, target, name })
    }
    await page.getByRole('link', { name: '返回今日' }).click()
    await has('继续练习')
    const note = await api('notes', {
      type: 'sentence',
      title: '用户私有摘录',
      source_text: '/lesson/2#sentence-0',
      content: '本人摘录内容',
    })
    await page.evaluate(() => localStorage.clear())
    await login(true, '/', 'different@example.test')
    await has('开始练习')
    await go(path)
    await wait(600)
    // Translation prompts are catalog content. Only responses, attempts and notes are private.
    await has(s.source_text)
    assert.equal(await page.locator('textarea').first().inputValue(), '')
    assert(!(await work('translation:' + s.id + ':jp2cn')))
    assert(note.id > 0)
    const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/notes/' + note.id))
    await go('/notes/' + note.id)
    assert([403, 404].includes((await response).status()))
    await wait(250)
    assert(!(await body()).includes('本人摘录内容'))
    assert((await body()).includes('返回'))
    await view('different-user')
    return results
  })

  await check('restore', async () => {
    const path = '**/audio/lessons/market.wav*'
    await page.route(path, (r) => r.fulfill({ status: 503, body: '' }))
    await goTo('/listening?level=N5', '暂时不可用')
    assert(!(await page.locator('[aria-label=今日听力建议]').innerText()).includes('朝の市場'))
    await goTo('/listening/6?sentence=1', '音频无法加载')
    await view('temporary')
    await page.unroute(path)
    await click('重试音频')
    const audio = page.locator('audio')
    await audio.evaluate((a) => a.play())
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.25)
    await audio.evaluate((a) => a.pause())
    const time = await audio.evaluate((a) => a.currentTime)
    assert(time > 0.25 && page.url().includes('sentence=1'))
    await view('retry-available')
    assert(!(await work('listening:6:1'))?.First.First)
    await goTo('/lesson/1/shadowing', '原音暂不可用')
    assert.equal(await page.getByText('重听', { exact: true }).filter({ visible: true }).count(), 0)
    await view('missing-shadowing')
    await click('重试音频')
    await has('原音暂不可用')
    await page.getByRole('link', { name: '学习本篇原文' }).click()
    await has('第 1 句 · 摘录')
    return { seconds: time }
  })
  await check('adminrights', async () => {
    // Independent browser origin, no CORS dependency.
    const token = await page.evaluate(() => localStorage.getItem('token'))
    await go('/words', panel)
    const code = await page.evaluate(
      async (t) => (await fetch('/api/admin/words', { headers: { Authorization: 'Bearer ' + t } })).status,
      token,
    )
    assert([401, 403].includes(code))
    await page.locator('form input').fill(env.COAST_KEY)
    await click('Login')
    await has('60 words')
    const row = page.locator('tbody tr').first()
    const old = await row.innerText()
    await click('Next →')
    await has(/Page\s*2/)
    await wait(300)
    assert.notEqual(await row.innerText(), old)
    await view('page-two')
    await click('← Prev')
    await has(/Page\s*1/)
    await wait(300)
    assert.equal(await row.innerText(), old)
    await click('+ Add New')
    await click('Save')
    await has('Enter a word or reading.')
    await click('Close')
    await page.reload()
    await has('60 words')
    assert.equal(await row.innerText(), old)
    await page.setViewportSize({ width: 320, height: 780 })
    await click('Next →')
    await has(/Page\s*2/)
    await view('page-two-mobile')
    return { learnerStatus: code, words: 60, pages: [1, 2, 1, 2] }
  })
  await check('createplan', async () => {
    await goTo('/study-plan', '保存计划')
    await click('保存计划')
    await has('调整我的计划')
    const saved = (await api('study-plan')).plan
    assert(saved.title.includes('N5') && !JSON.stringify(saved.time_slots).includes('N2'))
    await goTo('/', saved.title)
    assert(!(await body()).includes('还没有学习计划'))
    await view('with-plan')
    return { title: saved.title, slots: saved.time_slots.length }
  })
  await check('wordscope', async () => {
    await setup('due')
    const task = {
      id: 'words',
      title: '单词复习',
      description: '日常',
      path: '/words/review?level=N5',
      minutes: 10,
      review_target: 1,
    }
    await changePlan([[task], [{ ...task, review_target: 2 }]])
    for (const slot of ['early', 'late']) {
      await goTo('/words/review?level=all&plan_slot=' + slot + '&plan_task=words', '六项能力')
      await page.locator('summary').first().click()
      await click('N4')
      await has('当前没有到期词')
      await click('N5')
      await has('六项能力')
      assert(page.url().includes('plan_slot=' + slot) && page.url().includes('level=N5'))
      await view('filtered-' + slot)
    }
    const plan = await api('study-plan/today')
    assert(plan.slots.every((x) => !x.tasks[0].completed))
    return plan.slots.map((x) => x.tasks[0].completed)
  })

  await check('interface', async () => {
    await page.setViewportSize({ width: 320, height: 700 })
    await goTo('/words/review?word_id=1', '六项能力')
    const input = page.locator('.ink-input'),
      language = page.getByLabel('Language', { exact: true })
    await input.fill('み')
    const u = page.url()
    await click('外观')
    await wait(300)
    for (const [code, title] of [
      ['en', 'Six skills'],
      ['ja', '六つの技能'],
      ['zh', '六项能力'],
    ]) {
      await language.selectOption(code)
      await has(title)
      assert.equal(await input.inputValue(), 'み')
      assert.equal(page.url(), u)
      await page.reload()
      await has(title)
      assert.equal(await input.inputValue(), 'み')
      assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
      await view('draft-' + code)
    }
    const prefs = await state()
    assert.equal(prefs.Prefs.Theme, 2)
    await goTo('/settings', '外观')
    await view('night-settings')
    const me = await api('users/me')
    await goTo('/', '继续练习')
    await click('15 分钟')
    await wait(380)
    await click('安静模式')
    await wait(380)
    assert.deepEqual((await api('users/me')).jlpt_levels, me.jlpt_levels)
    const now = await state()
    assert.equal(now.Prefs.Usual, prefs.Prefs.Usual)
    assert.equal(now.Prefs.Goal, prefs.Prefs.Goal)
    return {
      theme: now.Prefs.Theme,
      goal: now.Prefs.Goal,
      usual: now.Prefs.Usual,
      minutes: now.Prefs.Minutes,
    }
  })
  await check('mic', async () => {
    // Synthetic stream for browser lifecycle only. No OS mic or scoring provider.
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const ctx = new AudioContext()
          const dest = ctx.createMediaStreamDestination()
          const osc = ctx.createOscillator()
          osc.connect(dest)
          osc.start()
          await ctx.resume()
          window.testTrack = dest.stream.getAudioTracks()[0]
          return dest.stream
        },
      })
    })
    let requests = 0
    await page.route('**/api/v1/speaking/evaluate', (r) => {
      requests++
      return r.fulfill({ status: 503, json: { error: { message: 'test offline' } } })
    })
    for (const i of [1, 2]) {
      await goTo('/speaking?material_id=' + i, '开始录音')
      await click('开始录音')
      await has('停止录音')
      await wait(750)
      await click('停止录音')
      await has('删除录音')
      const audio = page.locator('audio[src^="blob:"]')
      await audio.evaluate((a) => a.play())
      await wait(200)
      assert(await audio.evaluate((a) => a.currentTime > 0))
      await view('local-recording-' + i)
      assert.equal(requests, i - 1)
      await click('发送录音评分')
      await has('自动评分失败')
      assert.equal(requests, i)
      await view('service-denied-' + i)
      await click('删除录音')
      assert.equal(await audio.count(), 0)
      await click('开始录音')
      await has('停止录音')
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => true, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await has('开始录音')
      assert.equal(await page.evaluate(() => window.testTrack.readyState), 'ended')
      assert.equal(await audio.count(), 0)
      assert(!(await work('speaking:' + i + ':voice'))?.First.First)
    }
    return { requests, mode: 'synthetic browser input, isolated HTTP 503', automatic: 0 }
  })
  await check('totals', async () => {
    const stats = '/study?view=stats'
    await goTo(stats, '暂无数据')
    await view('empty-stats')
    await goTo('/words/review?word_id=1', '六项能力')
    await page.getByLabel('输入答案').fill('みず')
    await click('核对答案')
    await submit('word:1:3')
    await goTo('/words/review?word_id=2&mode=dictation', '六项能力')
    await click('翻卡')
    await click('翻面')
    await has('やま')
    await click('默写')
    await page.getByLabel('输入答案').fill('山')
    await click('核对答案')
    await submit('word:2:5')
    await goTo('/words/review?word_id=7', '六项能力')
    await page.getByLabel('输入答案').fill('やま')
    await click('核对答案')
    const original = await submit('word:7:3')
    await click('遮答重做')
    await submit('word:7:3', 'retry')
    await page.getByLabel('输入答案').fill('がっこう')
    await click('核对答案')
    const after = await submit('word:7:3')
    assert.deepEqual(original.First, after.First)
    assert.equal(original.Due, after.Due)
    await goTo('/speaking?material_id=1', '遮住原文，脱稿说')
    await click('遮住原文，脱稿说')
    await click('自评 2 星')
    await click('提交')
    await submit('speaking:1:voice')
    await goTo(stats, '1 / 3')
    const rows = (await state()).History
    assert.equal(rows.filter((x) => x.Formal).length, 3)
    assert.equal(rows.filter((x) => x.Formal && x.Correct && !x.Aids?.length).length, 1)
    assert.equal(rows.filter((x) => x.Self).length, 1)
    for (const n of [30, 7]) {
      await click(n + ' 天')
      await has('1 / 3')
      assert((await body()).includes('自评 1') && (await body()).includes('重做 1'))
      await view('stats-' + n)
    }
    return rows
  })
  await check('weekly', async () => {
    const path = 'https://www.jlpt.jp/e/samples/sampleindex.html'
    const task = { id: 'weekly-test', title: '每周测验', description: '每周题型', path, minutes: 15 }
    await changePlan([[task], [{ ...task, id: 'listening', title: '听力训练' }]])
    await goTo('/', '每周测验')
    const a = page.locator('a[href="' + path + '"]')
    assert.equal(await a.count(), 1)
    assert.equal(await a.getAttribute('target'), '_blank')
    assert(!(await page.locator('.coast-hero').innerText()).includes('每周测验'))
    await link('/listening?level=N2').waitFor()
    await view('weekly')
    await goTo('/shadowing', '课文跟读')
    await link('/lesson/1/shadowing').click()
    await has('私の一日')
    await goTo('/study?view=retry&id=missing', '材料不存在')
    await link('/study?view=solo').click()
    await has('选材与资料')
    return { official: path, opened: false }
  })
  await check('equivalence', async () => {
    const records = []
    for (const [i, title, src, first, final, result] of [
      [1, '話し方', '彼女は大きな声で話します。', '她讲话声音很响。', '她很大声地说话。', 'equivalent'],
      [2, '予定', '今天不去。', '今日は行かない。', '今日は行きます。', 'meaning_changed'],
    ]) {
      const s = await material(title, src)
      assert.equal(await setup('references'), i)
      const url = '/translation/practice?mode=free&sentence_id=' + s.id,
        key = 'translation:' + s.id + ':' + s.direction
      await goTo(url, '保存初译')
      const input = page.locator('textarea').first()
      await input.fill(first)
      await click('保存初译')
      await submit(key, 'revise')
      assert(!(await body()).includes(i === 1 ? '她讲话很大声。' : '今日は行きません。'))
      await input.fill(final)
      await click('提交译文')
      const w = await submit(key)
      const record = (await api('translation/records')).find((r) => r.sentence_id === s.id)
      assert.equal(record.assessment.result, result)
      assert.equal(w.Original, first)
      assert.equal(w.First.Answer, final)
      await view('translation-feedback-' + i)
      await page.reload()
      await has('查看本句历史')
      await click('查看本句历史')
      await page.locator('article').filter({ hasText: final }).waitFor()
      const orig = await api('translation/records/' + record.id)
      assert.equal(orig.assessment.result, result)
      await view('translation-record-' + i)
      await click('遮答重做')
      await submit(key, 'retry')
      await input.fill(record.reference_translation)
      await click('保存初译')
      await submit(key, 'revise')
      await click('提交译文')
      const retried = await submit(key)
      assert.deepEqual(retried.First, w.First)
      const old = await api('translation/records/' + record.id)
      assert.deepEqual(old.assessment, orig.assessment)
      assert.equal((await api('translation/records')).filter((a) => a.sentence_id === s.id).length, 2)
      records.push({
        id: s.id,
        direction: s.direction,
        first,
        final,
        recordId: record.id,
        assessment: record.assessment,
        revision: retried.Last.Answer,
      })
    }
    return records
  })

  const favorite = async (kind, id) =>
    page.evaluate(
      async ({ kind, id }) =>
        (
          await fetch('/api/v1/favorites/' + kind + '/' + id, {
            method: 'PUT',
            headers: { Authorization: 'Bearer ' + localStorage.getItem('token') },
          })
        ).ok,
      { kind, id },
    )
  await check('archives', async () => {
    const data = []
    assert(await favorite('reading_sentence', 'home-mini-reading'))
    await goTo('/favorites', 'この本はとてもおもしろくて')
    await link('#home-mini-reading').click()
    await has('とてもおもしろくて')
    assert(page.url().endsWith('#home-mini-reading'))
    await view('old-reading')
    for (const i of [1, 2]) {
      const t = await material('記録' + i, i === 1 ? '電車が来ます。' : '明日は雨です。')
      for (const [kind, id] of [
        ['word', i],
        ['grammar', i],
        ['translation', t.id],
        ['speaking', i],
      ])
        assert(await favorite(kind, id))
      const note = await api('notes', {
        type: 'sentence',
        title: '学習記録' + i,
        source_text: '/lesson/2#sentence-' + i,
        content: '原句' + i,
      })
      const items = [
        ['word', '/search/words/' + i, '练这个词'],
        ['grammar', '/grammar/' + i, '语境 1'],
        ['speaking', 'material_id=' + i, '遮住原文，脱稿说'],
        ['translation', 'sentence_id=' + t.id, '保存初译'],
      ]
      for (const [kind, href, label] of items) {
        const url = '/favorites?kind=' + kind
        await go(url)
        await link(href).waitFor()
        assert(!(await body()).includes('〜は〜です'))
        await link(href).click()
        await has(label)
        if (kind === 'word') {
          await page.getByText(label).click()
          await has('六项能力')
          assert.equal(new URL(page.url()).searchParams.get('word_id'), String(i))
          await page.getByLabel('输入答案').fill('しらない')
          await click('核对答案')
          await submit('word:' + i + ':3')
        }
        if (kind === 'translation') assert((await body()).includes(t.source_text))
        await page.locator('.coast-focus a').first().click()
        await has('我的收藏')
        assert.equal(page.url(), base + url)
      }
      await goTo('/notes/' + note.id, '返回课文原句')
      await click('返回课文原句')
      await has('第 ' + (i + 1) + ' 句 · 摘录')
      await page.locator('.coast-focus a').first().click()
      await has('原句' + i)
      assert(page.url().endsWith('/notes/' + note.id))
      await goTo('/mistakes?module=study&status=all', '错题本')
      await link('word_id=' + i).click()
      await has('查看记录')
      const key = 'word:' + i + ':3',
        first = (await work(key)).First
      await click('遮答重做')
      await submit(key, 'retry')
      await page.getByLabel('输入答案').fill(i === 1 ? 'みず' : 'やま')
      await click('核对答案')
      assert.deepEqual((await submit(key)).First, first)
      await page.locator('.coast-focus a').first().click()
      await has('错题本')
      assert(page.url().endsWith('/mistakes?module=study&status=all'))
      await view('mistakes-filter-' + i)
      await goTo('/favorites?kind=word', '我的收藏')
      const item = page.locator('li').filter({ has: link('/search/words/' + i) })
      await item.locator('button').last().click()
      await link('/search/words/' + i).waitFor({ state: 'hidden' })
      assert.equal((await api('notes/' + note.id)).content, '原句' + i)
      const q = i === 1 ? 2 : 4
      await goTo('/grammar/' + i + '?quiz=1#quiz-' + q, '语境 2')
      await page
        .locator('#quiz-' + q + ' button')
        .filter({ hasText: '勘误' })
        .first()
        .click()
      await page.locator('dialog textarea').fill('隔离复核原题' + i)
      await click('提交报告')
      await page.locator('dialog a[href="/errata"]').click()
      const target = link('/grammar/' + i + '?quiz=1')
      const [popup] = await Promise.all([page.waitForEvent('popup'), target.click()])
      await popup.getByText('语境 2', { exact: false }).first().waitFor({ timeout: 5000 })
      assert(popup.url().endsWith('#quiz-' + q))
      await popup.locator('.coast-focus a').first().click()
      await popup
        .getByText('隔离复核原题' + i, { exact: false })
        .first()
        .waitFor({ timeout: 5000 })
      await popup.close()
      data.push({ word: i, point: i, q, note: note.id, speaking: i, sentence: t.id })
    }
    await view('two-reports')
    return data
  })
  await check('routeMix', async () => {
    const course = '/study?view=course'
    await goTo(course, '完整一课')
    for (const [mode, n] of [
      ['安静练习', 2],
      ['只练沟通', 1],
      ['完整一课', 0],
    ]) {
      await click(mode)
      await wait(250)
      assert.equal((await state()).Prefs.Route, n)
      await view('course-' + n)
    }
    await click(/继续本课/)
    await page.waitForURL(/view=item/)
    const first = (await state()).Current
    await page.locator('.coast-focus a').first().click()
    await goTo('/study?view=pending', '继续上轮')
    await click('继续上轮')
    await page.waitForURL(/view=item/)
    assert.equal((await state()).Current, first)
    await goTo('/study?view=pending', '结束本轮')
    await click('结束本轮')
    await has('本轮小结')
    await goTo('/study?view=examples', '开始语法')
    await click('开始语法')
    await click('下一题')
    await click('2　で')
    await click('核对答案')
    await has('独立答对')
    await click('下一题')
    await click('1　に')
    await click('核对答案')
    await click('完成本组')
    await has('本轮小结')
    const state1 = (await state()).Finished
    assert(state1.module2 && !state1.module1)
    await goTo('/study?view=item&id=v32', '拼读')
    await page.getByLabel('输入答案').fill('かいさつぐち')
    await click('核对答案')
    await has('独立答对')
    await goTo('/words/review?word_id=1', '六项能力')
    await page.getByLabel('输入答案').fill('みず')
    await click('核对答案')
    await submit('word:1:3')
    await goTo(course, '已完成 · 再练')
    assert.deepEqual((await state()).Finished, state1)
    await view('course-mix')
    return { first, finished: state1 }
  })
  await check('nested', async () => {
    await goTo('/translation/practice?mode=free', '粘贴文本')
    const paste = page.getByPlaceholder('粘贴日语或中文文本…')
    if (!(await paste.isVisible())) await click('+ 导入新素材')
    await page.getByPlaceholder('素材标题（可选）').fill('案内を読む')
    await paste.fill('本日は臨時休業です。')
    await click('导入')
    await page.getByText('案内を読む', { exact: true }).first().click()
    await has('保存初译')
    const input = page.locator('textarea:visible').first()
    await input.fill('今天临时')
    await page.waitForURL(/at=/)
    const target = page.url()
    await click('查语法')
    await has('语法学习')
    await page.goBack()
    await has('保存初译')
    assert.equal(await input.inputValue(), '今天临时')
    await click('查语法')
    await has('语法学习')
    await page.getByText('介绍自己', { exact: true }).first().click()
    await has('语境观察')
    await page.reload()
    await has('语境观察')
    await click(/返回翻译|返回原题|返回本题/)
    await has('保存初译')
    assert.equal(new URL(page.url()).searchParams.get('at'), new URL(target).searchParams.get('at'))
    assert.equal(await input.inputValue(), '今天临时')
    await view('nested-return')
    assert(!(await state()).History?.length)
    return {
      source: new URL(target).searchParams.get('source_id'),
      at: new URL(target).searchParams.get('at'),
    }
  })

  for (const [i, start, line] of [
    [6, '一つ', '一つ百円でした。'],
    [7, '水曜日は', '水曜日は休みです。'],
  ])
    await check('slow' + i, async () => {
      const task = {
        id: 'listening',
        title: '听力训练',
        description: '练习',
        path: '/listening/' + i,
        minutes: 10,
      }
      await changePlan([[task], [{ ...task, id: 'read', title: '自选课文', path: '/lesson?level=N5' }]])
      await goTo('/', '听力训练')
      const primary = page.locator('.coast-hero a')
      assert((await primary.getAttribute('href')).includes('/listening/' + i))
      await primary.click()
      await page.locator('audio').waitFor()
      const audio = page.locator('audio').first()
      await page.locator('fieldset input').first().check()
      assert(await button('提交理解题，进入精听').isDisabled())
      await audio.evaluate((a) => a.play())
      await page.waitForFunction(() => document.querySelector('audio').ended, null, { timeout: 12500 })
      await click('提交理解题，进入精听')
      await click(/重听错项/)
      const article = page.locator('article').nth(1)
      await article.getByRole('button', { name: /0.75/ }).click()
      await wait(510)
      await page.waitForFunction(() => document.querySelector('audio').paused, null, { timeout: 9000 })
      const key = 'listening:' + i + ':1'
      assert.equal((await work(key)).Aid, '慢听')
      assert(!(await work('listening:' + i + ':0'))?.Aid)
      await article.getByText('听写', { exact: true }).click()
      await click('词块拼句')
      await click(start)
      await click('键盘听写')
      const field = page.getByLabel('第 2 句听写')
      assert.equal(await field.inputValue(), start)
      await field.fill(line)
      await click('提交评分')
      const answer = (await submit(key)).First
      assert(answer.Correct && answer.Aids?.length)
      await view('slow-' + i)
      return { i, answer }
    })

  await check('lookup', async () => {
    const path = '/lesson/2#sentence-1'
    await goTo(path, '第 2 句 · 摘录')
    await page.locator('.coast-focus .lookup').click()
    const dialog = page.locator('dialog[open]')
    const field = dialog.locator('input').first()
    await field.fill('水')
    await field.press('Enter')
    await dialog.getByText('水', { exact: true }).first().click()
    await dialog.getByText('みず', { exact: true }).filter({ visible: true }).first().waitFor()
    await view('word-dialog')
    await dialog.getByText('打开完整搜索页').click()
    await has('全局搜索')
    await link('/search/words/1').click()
    await has('みず')
    await page.locator('main a[href^="/search?"]').first().click()
    await has('全局搜索')
    await click('即时翻译')
    await has('即时翻译')
    await page.goBack()
    await has('查词和语法')
    const box = page.locator('form input:visible').first()
    await box.fill('好き')
    await box.press('Enter')
    await link('/grammar/2').click()
    await has('语境 1')
    assert(!(await body()).includes('〜が好きです／嫌いです'))
    await page.locator('.coast-focus a').first().click()
    await has('全局搜索')
    await page.getByRole('link', { name: '回到原题' }).click()
    await has('第 2 句 · 摘录')
    assert.equal(page.url(), base + path)
    await goTo('/grammar/2?quiz=1', '语境 1')
    await page.locator('.coast-focus .lookup').click()
    await field.fill('好き')
    await field.press('Enter')
    await dialog.getByText('表达喜好', { exact: true }).first().click()
    await dialog.getByText('查看接续、用法与例句').click()
    await dialog.getByText('〜が好きです／嫌いです').first().waitFor()
    await view('help-dialog')
    await dialog.getByRole('button', { name: '关闭查词' }).click()
    await page.reload()
    await has('已用辅助')
    const p = (await state()).Practice
    assert(!p['grammar:1:1']?.Aid && !p['grammar:1:2']?.Aid)
    assert(p['grammar:2:3']?.Aid && p['grammar:2:4']?.Aid)
    assert(!(await state()).History?.length)
    return { original: path, exposed: Object.keys(p).filter((k) => p[k].Aid) }
  })
  await check('swap', async () => {
    await setup('due')
    const task = {
      id: 'words',
      title: '单词复习',
      description: '日常',
      path: '/words/review?level=N5',
      minutes: 10,
      review_target: 1,
    }
    await changePlan([[task], [{ ...task, review_target: 2 }]])
    const results = []
    for (const [i, word, wrong] of [
      [1, '水', 'やま'],
      [2, '山', 'みず'],
    ]) {
      const bare = '/words/review?level=N5&at=' + i
      const scheduled = bare + '&plan_slot=early&plan_task=words'
      await goTo(i === 1 ? bare : scheduled, '六项能力')
      assert.equal(await page.locator('h2.prompt').innerText(), word)
      await click('认义')
      await page.locator('.options button').filter({ hasText: word }).click()
      await click('核对答案')
      assert((await submit('word:' + i + ':1')).First.Correct)
      await click('拼读')
      await page.getByLabel('输入答案').fill(wrong)
      await click('核对答案')
      const read = await submit('word:' + i + ':3')
      assert(!read.First.Correct)
      await click('翻卡')
      await click('翻面')
      await click('默写')
      await page.getByLabel('输入答案').fill(word)
      await click('核对答案')
      const written = await submit('word:' + i + ':5')
      assert(written.First.Aids?.length && written.First.Correct)
      await goTo(i === 2 ? bare : scheduled, '查看记录')
      await view('swap-' + i)
      const saved = await work('word:' + i + ':3')
      assert.deepEqual(saved.First, read.First)
      assert.equal(saved.Due, read.Due)
      results.push({ id: i, read: read.First, dictation: written.First })
    }
    return results
  })
  await check('offline', async () => {
    await goTo('/words/review?word_id=1', '六项能力')
    await page.getByLabel('输入答案').fill('みず')
    await submit('word:1:3', 'draft')
    await page.context().setOffline(true)
    await click('核对答案')
    await has('同步中断')
    assert.equal(await page.getByLabel('输入答案').inputValue(), 'みず')
    await view('offline')
    await page.context().setOffline(false)
    assert(!(await work('word:1:3')).First.First)
    await click('重试同步')
    const w = await submit('word:1:3')
    assert.equal((await state()).History.length, 1)
    assert(w.First.Correct)
    return w.First
  })

  await check('forms', async () => {
    const q = await api('writing/queue?question_id=4')
    assert.equal(q.length, 1)
    assert.equal(q[0].id, 4)
    assert(!q[0].expected_answer)
    await goTo('/writing/questions?question_id=4', 'がっこう')
    const input = page.locator('#writing-single-answer')
    const send = page.locator('form:has(#writing-single-answer) button[type=submit]')
    await input.fill('学交')
    await submit('question:4:input', 'draft')
    await page.reload()
    await has('がっこう')
    assert.equal(await input.inputValue(), '学交')
    await send.click()
    const first = await submit('question:4:input')
    assert(first.First.Formal && !first.First.Correct && first.First.Correction === '学校')
    await view('R17-wrong')
    await click('遮答重做')
    await submit('question:4:input', 'retry')
    assert(!(await body()).includes('学校'))
    await input.fill('学校')
    await send.click()
    const final = await submit('question:4:input')
    assert.deepEqual(final.First, first.First)
    assert(final.Last.Correct)
    await has('100')
    await view('R17-right')
    await goTo('/writing/questions?question_id=999999', '原题不可用')
    await link('/writing').first().click()
    await goTo('/writing/questions', '单题练习')
    await page.waitForURL(/question_id=\d+/)
    const title = await page.locator('#writing-single-question').textContent()
    await page.reload()
    assert.equal(await page.locator('#writing-single-question').textContent(), title)
    await page.evaluate(() => localStorage.clear())
    await goTo('/register?returnTo=%2Flesson%2F2%23sentence-1', '注册')
    await page.locator('#name').fill('试用')
    await page.locator('#email').fill('fresh@example.test')
    await page.locator('#password').fill(password)
    await page.locator('#confirm').fill(password + '9')
    await page.locator('form button[type=submit]').click()
    await has('密码不一致')
    await page.locator('#confirm').fill(password)
    await page.locator('form button[type=submit]').click()
    await has('はじめまして')
    assert.equal(new URL(page.url()).hash, '#sentence-1')
    assert(!(await work('question:4:input')))
    return {
      key: final.ID,
      first: first.First.Result,
      retry: final.Last.Result,
      reopened: title,
      registeredReturn: new URL(page.url()).hash,
    }
  })
  await check('connection', async () => {
    const tried = []
    page.on('request', (r) => {
      const url = new URL(r.url())
      if (url.pathname.includes('note-sync') && r.method() !== 'GET')
        tried.push(r.method() + ' ' + url.pathname)
    })
    const config = {
      name: '离线记录',
      data_source_id: '1234567890abcdef1234567890abcdef',
      token_env: 'JLA_LOCALOFFLINE_NOTION_TOKEN',
      title_property: 'Name',
      tags_property: 'Tags',
      flow_id_property: '',
      sync_tags: ['N5'],
    }
    const saved = await api('note-sync/targets', config)
    assert(saved.id && !saved.has_token)
    const first = await api('note-sync/targets')
    assert.deepEqual((await api('note-sync/targets/' + saved.id + '/deletions')) ?? [], [])
    await goTo('/settings', '外观')
    const select = page.locator('select').filter({ has: page.locator('option', { hasText: config.name }) })
    await select.selectOption({ label: config.name })
    await has('后端尚未配置')
    const volume = page.locator('input[type=range]').first()
    await volume.focus()
    await volume.press('Home')
    await volume.press('ArrowRight')
    const level = await volume.inputValue()
    await click('月夜')
    await wait(400)
    await goTo('/study?view=review', '暂无待练')
    await goTo('/settings', '外观')
    assert.equal(await volume.inputValue(), level)
    await select.selectOption({ label: config.name })
    await has('后端尚未配置')
    assert.deepEqual(await api('note-sync/targets'), first)
    assert.deepEqual(tried, ['POST /api/v1/note-sync/targets'])
    await view('local-options')
    return { retained: true, credentials: false, requests: tried.length, volume: level }
  })
  await check('newnote', async () => {
    await goTo('/notes/new', '新建笔记')
    await click('句子')
    await page.locator('#note-title').fill('田中さんの学校')
    await page.locator('#note-content').fill('自己紹介を書き留める。')
    await page.locator('#note-source').fill('/lesson/2#sentence-1')
    await page.locator('form button[type=submit]').click()
    await page.waitForURL(/\/notes\/\d+/)
    const url = new URL(page.url()).pathname
    await has('田中さんの学校')
    await page.reload()
    await has('自己紹介を書き留める。')
    await view('saved-note')
    await click('返回课文原句')
    await has('第 2 句 · 摘录')
    await page.locator('.coast-focus a').first().click()
    await has('田中さんの学校')
    assert.equal(new URL(page.url()).pathname, url)
    assert(!(await state()).History?.length)
    return { url, source: '/lesson/2#sentence-1' }
  })
  assert.deepEqual(
    results.filter((r) => !r.passed).map((r) => r.name),
    [],
  )
}
