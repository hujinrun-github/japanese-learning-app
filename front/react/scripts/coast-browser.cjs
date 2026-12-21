// Only run from TestCoastBrowser with an isolated schema and ephemeral loopback endpoints.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const out = path.resolve(process.env.COAST_OUT || '../../tmp/coast-evidence')
fs.mkdirSync(out, { recursive: true })
const dump = (name, data) => fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2))
const url = (p) => /^(http:\/\/127\.0\.0\.1:\d+)$/.test(p)
const env = process.env
if (!env.COAST_RECHECK && !env.COAST_GRID && !env.COAST_STEPS) env.COAST_STEPS = 'all'
if (env.COAST_HOME_OFF) env.VITE_STUDY_HOME = 'off'
assert(url(env.LEARNER_API_URL) && url(env.COAST_ADMIN) && env.COAST_KEY)
const routes = [
  '',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/',
  '/study',
  '/search?q=水&type=words',
  '/search/words/1',
  '/words/review?level=all',
  '/grammar?level=N5',
  '/grammar/1?quiz=1',
  '/speaking?level=N5',
  '/listening?level=N5',
  '/listening/1',
  '/writing',
  '/writing/practice',
  '/writing/questions',
  '/lesson?level=N5',
  '/lesson/2#sentence-0',
  '/lesson/1/shadowing',
  '/notes',
  '/notes/new',
  '/notes/1',
  '/translation',
  '/translation/practice?mode=free',
  '/translation/practice/grammar?mode=free',
  '/translation/practice/grammar/1?mode=free',
  '/study-plan',
  '/settings',
  '/errata',
  '/favorites',
  '/mistakes',
  '/unknown',
  '/login',
  '/',
  '/words',
  '/grammar',
  '/speaking',
  '/writing',
  '/translation',
  '/practice-links',
  '/shadowing-materials',
  '/users',
  '/records',
  '/errata',
  ...[
    'today',
    'solo',
    'review',
    'stats',
    'studio',
    'course',
    'words',
    'read&id=0',
    'deep&id=01',
    'item&id=v32',
    'retry&id=v32',
    'source&id=r01',
    'summary',
    'pending',
  ].map((v) => '/study?view=' + v),
  '/shadowing',
]
;(async () => {
  const { createServer } = await import('vite')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coast-vite-'))
  const config = (tag) => ({
    cacheDir: path.join(tmp, tag),
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  })
  const learner = await createServer(config('learner'))
  const admin = await createServer({
    ...config('admin'),
    root: path.resolve('../admin'),
    server: { ...config('admin').server, proxy: { '/api/admin': env.COAST_ADMIN } },
  })
  await learner.listen()
  await admin.listen()
  const base = learner.resolvedUrls.local[0].slice(0, -1),
    panel = admin.resolvedUrls.local[0].slice(0, -1)
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] })
  let page,
    errors = []
  const size = (width) => ({ width, height: width === 390 ? 844 : 940 })
  async function open() {
    const context = await browser.newContext({ viewport: size(1360), reducedMotion: 'reduce' })
    page = await context.newPage()
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log('PAGEERROR', e.message.slice(0, 160))
    })
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('/api/'))
        console.log('http', r.status(), new URL(r.url()).pathname)
    })
    page.setDefaultTimeout(5000)
  }
  const go = (p, root = base) => page.goto(root + p, { waitUntil: 'domcontentloaded' })
  const button = (text) => page.getByRole('button', { name: text, exact: typeof text === 'string' }).first()
  const click = (text) => button(text).click()
  const has = (text) => page.getByText(text, { exact: false }).first().waitFor()
  const body = () => page.locator('body').innerText()
  const wait = (ms) => page.waitForTimeout(ms)
  const shot = (name) =>
    page.screenshot({
      path: path.join(out, name + '.png'),
      animations: 'disabled',
      maskColor: '#d2dfd9',
      mask: [
        page.locator(
          'input[readonly],input[disabled][type=text],input[type=email]:not(:placeholder-shown),input[type=password]:not(:placeholder-shown)',
        ),
        page.getByText(/@example\.test/),
      ],
    })
  async function login(register, target = '/', email = 'study@example.test') {
    await go((register ? '/register' : '/login') + '?returnTo=' + encodeURIComponent(target))
    const fields = page.locator('form input')
    const pw = 'Test-' + require('node:crypto').randomUUID()
    for (const [i, v] of (register ? ['海岸', email, pw, pw] : [email, pw]).entries())
      await fields.nth(i).fill(v)
    await page.locator('form button[type=submit]').click()
    await page.locator('.coast').waitFor()
    assert.equal(new URL(page.url()).pathname, target.split(/[?#]/)[0])
    return pw
  }
  const api = (p, data) =>
    page.evaluate(
      async ([p, data]) => {
        const res = await fetch('/api/v1/' + p, {
          method: data ? 'POST' : 'GET',
          headers: {
            'content-type': 'application/json',
            Authorization: 'Bearer ' + localStorage.getItem('token'),
          },
          body: JSON.stringify(data),
        })
        if (!res.ok) throw Error(p + ' ' + res.status)
        return (await res.json()).data
      },
      [p, data],
    )
  const state = () => api('study')
  const work = async (id) => (await state()).Practice?.[id]
  async function grid() {
    const result = []
    const checks = [
      '',
      '免登录体验',
      '注册',
      '忘记密码',
      '忘记密码',
      '开始练习',
      '七分進んだ時計',
      '全局搜索',
      '水，水分',
      '当前没有到期词',
      '语法学习',
      '私___学生です。',
      '口语练习',
      '听力训练',
      '私の一日',
      '写作主题',
      '写作练习',
      '单题练习',
      '课文阅读',
      'はじめまして',
      '私の一日',
      '我的笔记',
      '新建笔记',
      '问候的表达',
      '选择翻译来源',
      '粘贴文本',
      '语法学习',
      '介绍自己',
      '学习计划',
      '外观',
      '我的勘误',
      '我的收藏',
      '错题本',
      '未找到此页面',
      'Admin Login',
      '60 words',
      '60 words',
      '20 points',
      '20 questions',
      '51 questions',
      '0 sentences',
      'Find a practice item',
      'Shadowing Materials',
      '1 users',
      '0 records',
      'Exercise reports',
      '开始练习',
      '选材与资料',
      '学习成果',
      '本周',
      '读听自习室',
      '海边之约',
      '车站里的三个词',
      '七分進んだ時計',
      '第 2 句',
      '拼读',
      '拼读',
      '七分進んだ時計',
      '本轮小结',
      '没有未结束的练习',
      '课文跟读',
    ]
    await api('notes', {
      type: 'sentence',
      title: '问候的表达',
      source_text: '/lesson/2#sentence-0',
      content: 'はじめまして。',
    })
    for (const width of [1360, 390, 320]) {
      await page.setViewportSize(size(width))
      const session = await page.evaluate(() => localStorage.getItem('token'))
      for (let i = 1; i <= 60; i++) {
        if (i === 1) await page.evaluate(() => localStorage.removeItem('token'))
        if (i === 5) await page.evaluate((t) => localStorage.setItem('token', t), session)
        const manage = i >= 34 && i <= 45
        if (i === 34) {
          await go('/login', panel)
          await page.evaluate(() => sessionStorage.removeItem('admin_token'))
        }
        if (i === 35) {
          await go('/grammar', panel)
          await page.locator('form input').fill(env.COAST_KEY)
          await page.locator('form button[type=submit]').click()
          await page.waitForURL(panel + '/grammar')
        }
        const name = 'R' + String(i).padStart(2, '0') + '-' + width
        await go(routes[i], manage ? panel : base)
        await page
          .waitForFunction(() => document.body.innerText.trim().length >= 5, null, { timeout: 4000 })
          .catch(() => {})
        await wait(265)
        await page
          .waitForFunction((s) => document.body.innerText.includes(s), checks[i], { timeout: 1200 })
          .catch(() => {})
        const matches = (await body()).includes(checks[i])
        const text = (await body())
          .replace(/\s+/g, ' ')
          .replace(/\S+@\S+/g, '***')
          .slice(0, 180)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        const loc = new URL(page.url())
        console.log(name, overflow, loc.pathname, text.slice(0, 56))
        await shot(name)
        const expected = { 4: '/forgot-password', 35: '/words' }[i] || new URL(routes[i], base).pathname
        result.push({
          i,
          width,
          checked: checks[i],
          matches: matches && loc.pathname === expected,
          url: routes[i],
          location: loc.pathname + loc.search + loc.hash,
          overflow,
          text,
          errors: errors.splice(0),
        })
        dump('routes', result)
      }
    }
    assert.equal(result.length, 180)
    assert.deepEqual(
      result
        .filter((r) => !r.matches || r.errors.length || r.overflow > 0)
        .map((r) => r.i + '-' + r.width + '-' + r.overflow),
      [],
    )
  }
  try {
    await open()
    await login(true)
    await page.locator('.coast-hero a').waitFor()
    console.log('HOME', (await body()).slice(0, 260))
    await shot('today')
    await page.locator('.coast-hero a').click()
    await wait(500)
    assert.match(page.url(), /\/grammar\/1\?quiz=1/)
    await has('私___学生です。')
    assert.equal(await page.locator('nav:visible').count(), 0)
    console.log('START', page.url(), (await body()).slice(0, 220))
    await shot('start')
    if (env.COAST_GRID) await grid()
    if (env.COAST_RECHECK)
      await require('./coast-review.cjs')({
        browser,
        base,
        panel,
        launch: async () => {
          await open()
          return page
        },
        getPage: () => page,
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
      })
    if (env.COAST_STEPS) await journeys()
  } catch (e) {
    console.log('FAILED', new URL(page.url()).pathname, (await body().catch(() => '')).slice(0, 450))
    await shot('failed').catch(() => {})
    throw e
  } finally {
    await browser.close()
    await learner.close()
    await admin.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  async function journeys() {
    const results = [],
      only = env.COAST_STEPS
    const link = (s) => page.locator('a:visible[href*="' + s + '"]').first()
    const snapshot = async (name) => {
      await wait(150)
      await shot(name)
    }
    const confirm = async (id, step = 'done') => {
      for (let n = 0; n < 30; n++) {
        const w = await work(id)
        if (w?.Step === step) return w
        await wait(100)
      }
      throw Error('not persisted ' + id + ' ' + step)
    }
    const feedback = async (id) => {
      const w = await confirm(id)
      await has('遮答重做')
      assert(w.First.First && w.Due)
      return w
    }
    const review = async (id) => {
      const w = await confirm(id)
      await page.reload()
      await wait(250)
      assert.equal((await work(id)).First.Answer, w.First.Answer)
      await go('/study?view=review')
      await has('我的材料')
      const row = page
        .locator('.line')
        .filter({
          hasText: id.startsWith('grammar:') ? '语法 · ' + id.split(':').slice(1).join(' / ') : w.Title,
        })
      const target = new URL(w.Path, base)
      target.searchParams.delete('back')
      const links = await row.locator('a').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
      const index = links.findIndex((h) => {
        const u = new URL(h, base)
        return (
          u.pathname === target.pathname &&
          u.hash === target.hash &&
          Array.from(target.searchParams).every(([k, v]) => u.searchParams.get(k) === v)
        )
      })
      assert(index >= 0, 'review target ' + w.Path)
      await row.locator('a').nth(index).click()
      await has('遮答重做')
    }
    const pause = async (name, match) => {
      const prev = page.url()
      await page.locator('.coast-focus a').first().click()
      await wait(280)
      assert.notEqual(page.url(), prev)
      await page.goBack()
      await has(match)
      await snapshot(name + '-restored')
    }
    const test = async (name, fn) => {
      if (only !== 'all' && !only.split(',').some((k) => name.startsWith(k))) return
      console.log('CASE', name)
      try {
        await fn()
        assert.deepEqual(errors, [])
        results.push({ name, passed: true })
      } catch (e) {
        await snapshot(name + '-error')
        const diagnostic = (await body()).replace(/\s+/g, ' ').slice(0, 390)
        console.log('FAILCASE', name, e.message.slice(0, 240), diagnostic)
        results.push({ name, passed: false, error: e.message.slice(0, 200) })
      }
      errors = []
      dump('journeys', results)
    }
    await test('navigation', async () => {
      await go('/')
      await has('开始练习')
      assert.equal(await page.locator('a[href*="words/review"]').count(), 0)
      const target = await page.locator('.coast-hero a').getAttribute('href')
      await go('/study?view=today')
      assert.equal(await page.locator('.coast-hero a').getAttribute('href'), target)
      await click('3 分钟')
      await wait(300)
      await click('安静模式')
      await has('恢复声音')
      await click('休息一天')
      await has('今天休息')
      await click('取消休息')
      await has('开始练习')
      await click('恢复声音')
      await wait(250)
      await page.setViewportSize(size(390))
      await page.locator('.coast-dock a').nth(1).click()
      await has('选材与资料')
      await link('/lesson?level=N5').click()
      await has('はじめまして')
      await page.getByText('はじめまして', { exact: true }).first().click()
      await has('泛读')
      assert.equal(new URL(page.url()).pathname, '/lesson/2')
      await snapshot('mobile-lesson')
      await page.reload()
      await has('東京大学の三年生です。')
      await page.goBack()
      await has('私の一日')
      await go('/settings')
      await click('月夜')
      await wait(300)
      await go('/lesson/2#sentence-1')
      await has('第 2 句 · 摘录')
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'night')
      await snapshot('night')
      await go('/settings')
      await click('海岸')
      await wait(320)
    })
    await test('particle', async () => {
      await go('/grammar')
      await click('先看语境 · に 和 で')
      await has('駅で友だちと会います。')
      await page.getByText('试着补全约定').click()
      await click('で')
      await click('提交答案')
      assert(!(await feedback('particle:1:time')).First.Correct)
      await snapshot('time')
      await page.getByText('换个语境 · 图书馆').click()
      await click('で')
      await click('提交答案')
      assert((await feedback('particle:2:place')).First.Correct)
      assert(!(await work('particle:1:time')).First.Correct)
      await snapshot('place')
    })
    await test('outage', async () => {
      const target = '/lesson/2#sentence-1'
      await page.route('**/api/v1/study', (r) => r.fulfill({ status: 503, body: 'unavailable' }))
      await go(target)
      await has('已保留当前目标')
      assert(page.url().endsWith(target))
      await snapshot('unavailable')
      await page.unroute('**/api/v1/study')
      await click('重试同步')
      await has('第 2 句 · 摘录')
      assert(page.url().endsWith(target))
      await has('私は田中と申します。')
      await snapshot('recovered')
    })
    await test('missing', async () => {
      await go('/listening/1?sentence=1')
      await has('音频无法加载')
      await click('重试音频')
      await has('音频无法加载')
      assert.equal(await page.locator('audio').evaluate((a) => a.played.length), 0)
      await snapshot('no-audio')
      await page.getByText('学习本篇原文').click()
      await has('私の一日')
      assert(page.url().endsWith('#sentence-1'))
      await go('/translation/practice?mode=free')
      await has('粘贴文本')
      await snapshot('empty-translation')
    })
    for (const i of [1, 2]) {
      await page.setViewportSize(size(i === 1 ? 1360 : 390))
      await test('word' + i, async () => {
        const [word, wrong, right] = i === 1 ? ['水', 'やま', 'みず'] : ['山', 'みず', 'やま']
        await go('/search?q=' + word + '&type=words')
        await link('/search/words/' + i).click()
        await page.getByText('练这个词').click()
        await has('六项能力')
        await click('认义')
        await page.locator('.options button').filter({ hasText: word }).click()
        await click('核对答案')
        assert((await feedback('word:' + i + ':1')).First.Correct)
        await click('拼读')
        const id = 'word:' + i + ':3'
        const answer = page.getByLabel('输入答案')
        await answer.fill(wrong)
        await confirm(id, 'draft')
        await click('外观')
        await wait(240)
        assert.equal(await answer.inputValue(), wrong)
        await click('外观')
        await wait(240)
        await pause('word' + i, '拼读')
        assert.equal(await answer.inputValue(), wrong)
        await click('核对答案')
        assert.equal((await feedback(id)).First.Correct, false)
        await snapshot('word' + i + '-mistake')
        await review(id)
        await click('遮答重做')
        await answer.fill(right)
        await click('核对答案')
        const w = await feedback(id)
        assert.equal(w.First.Answer, wrong)
        assert(w.Last.Correct)
        await snapshot('word' + i + '-correct')
        await click('熟悉')
        await has('本轮已完成')
      })
      await test('grammar' + i, async () => {
        const point = await api('grammar/' + i)
        const q = point.quiz_questions
        if (i === 1) {
          await go('/grammar/1?quiz=1&back=%2F')
        } else {
          await go('/grammar?level=N5')
          await page.getByText('表达喜好', { exact: true }).first().click()
          assert(!(await body()).includes(point.name))
        }
        await has('语境 1')
        const id = 'grammar:' + i + ':' + q[0].id
        const fill = page.locator('#quiz input[type=text]')
        await fill.fill('で')
        await confirm(id, 'draft')
        await pause('grammar' + i, '语境 1')
        assert.equal(await fill.inputValue(), 'で')
        await click('换个语境')
        await page.reload()
        await has('语境 2')
        await page.locator('#quiz input[type=radio]').first().check()
        await click('提交答案')
        await feedback(id)
        await snapshot('grammar' + i + '-result')
        await review(id)
        await click('遮答重做')
        await wait(250)
        await fill.fill(i === 1 ? 'は' : 'が')
        await click('换个语境')
        await page.locator('#quiz input[type=radio]').last().check()
        await click('提交答案')
        assert((await feedback(id)).Last.Correct)
      })
      await test('reading' + i, async () => {
        await go('/lesson?level=N5')
        await page
          .getByText(i === 1 ? '私の一日' : 'はじめまして', { exact: true })
          .first()
          .click()
        await has('泛读')
        await click('只记已读')
        await button('已读').waitFor()
        assert((await work('lesson:' + i + ':0')).Read)
        await click('收起原文，回想大意')
        const pos = i === 1 ? 0 : 2
        const id = 'lesson:' + i + ':' + pos,
          detail = 'detail:' + i + ':' + pos
        await has(i === 1 ? '主人公每天几点起床' : '田中是大学几年级')
        await click(i === 1 ? '八時半' : '二年生')
        await confirm(detail, 'draft')
        await pause('reading' + i, '提交理解，找证据')
        assert.equal(await button(i === 1 ? '八時半' : '二年生').getAttribute('aria-pressed'), 'true')
        await click('提交理解，找证据')
        await has('核对证据')
        await snapshot('reading' + i + '-proof')
        await page
          .locator('button[lang=ja]')
          .nth(i === 1 ? 2 : 1)
          .click()
        await click('核对证据')
        assert.equal((await feedback(id)).First.Correct, false)
        assert.equal((await feedback(detail)).First.Correct, false)
        await snapshot('reading' + i + '-feedback')
        await review(id)
        await click('遮答重做')
        await click(i === 1 ? '七時' : '三年生')
        await click('提交理解，找证据')
        await page.locator('button[lang=ja]').nth(pos).click()
        await click('核对证据')
        assert((await feedback(id)).Last.Correct)
        assert((await feedback(detail)).Last.Correct)
        await page.getByText('回到原句', { exact: true }).click()
        await has('第 ' + (pos + 1) + ' 句 · 摘录')
        await page.reload()
        await has('第 ' + (pos + 1) + ' 句 · 摘录')
      })
      await test('speaking' + i, async () => {
        const m = (await api('speaking/materials'))[i - 1]
        await go('/speaking')
        await page
          .getByText(m.title || m.text, { exact: true })
          .first()
          .click()
        await has('遮住原文，脱稿说')
        const id = 'speaking:' + m.id + ':voice'
        await click('开始录音')
        await wait(350)
        await snapshot('permission' + i)
        await click('遮住原文，脱稿说')
        await confirm(id, 'revise')
        await pause('speaking' + i, '试着用自己的话')
        await click('自评 3 星')
        await click('提交')
        assert((await feedback(id)).First.Self)
        await snapshot('speaking' + i + '-result')
        await review(id)
        await click('遮答重做')
        await click('遮住原文，脱稿说')
        await confirm(id, 'revise')
        await click('自评 4 星')
        await click('提交')
        await feedback(id)
      })
      await test('writing' + i, async () => {
        await go('/writing')
        const a = page.locator('a[href^="/writing/practice?topic_id="]').nth(i - 1)
        const href = await a.getAttribute('href')
        const id = 'writing:' + new URL(href, base).searchParams.get('topic_id') + ':essay'
        await a.click()
        const input = page.locator('textarea').first()
        const initial =
          i === 1 ? '私は学生です。東京で日本語を勉強しています。' : '週末は公園で友達と一緒に走ります。'
        await input.fill(initial)
        await click('保存初稿，开始修改')
        await confirm(id, 'revise')
        await pause('writing' + i, '第二稿')
        assert.equal(await input.inputValue(), initial)
        await input.fill(initial + '毎日楽しいです。')
        await click('提交定稿')
        assert.equal((await feedback(id)).Original, initial)
        await snapshot('writing' + i + '-result')
        await review(id)
        await click('遮答重做')
        await input.fill(initial)
        await click('保存初稿，开始修改')
        await confirm(id, 'revise')
        await input.fill(initial + 'また明日。')
        await click('提交定稿')
        await feedback(id)
      })
      await test('translation' + i, async () => {
        const title = i === 1 ? '雨天的约定' : '车站等候'
        await api('translation/sources', {
          title,
          source_type: 'manual',
          content: i === 1 ? '明日は雨なので、家で本を読みます。' : '明天下午三点在车站等你。',
        })
        await go('/translation')
        await page.getByText(title, { exact: true }).click()
        await has('保存初译')
        const source = new URL(page.url()).searchParams.get('source_id')
        const s = (await api('translation/sentences?source_id=' + source))[0]
        assert.equal(s.direction, i === 1 ? 'jp2cn' : 'cn2jp')
        const id = 'translation:' + s.id + ':' + s.direction
        const input = page.locator('textarea').first()
        const draft = i === 1 ? '明天下雨，在家看书。' : '明日駅で待っています。'
        await input.fill(draft)
        await click('保存初译')
        await confirm(id, 'revise')
        await pause('translation' + i, '修改译文')
        await input.fill(i === 1 ? '因为明天下雨，所以在家看书。' : '明日の午後三時に駅で待っています。')
        await click('提交译文')
        await feedback(id)
        await snapshot('translation' + i + '-result')
        await review(id)
        await click('遮答重做')
        await input.fill(draft)
        await click('保存初译')
        await confirm(id, 'revise')
        await click('提交译文')
        await feedback(id)
      })
      await test('listening' + i, async () => {
        await go('/listening?level=N5')
        await page
          .getByRole('heading', { name: i === 1 ? '朝の市場' : '図書館の休み', exact: true })
          .first()
          .click()
        const id = 'listening:' + (i + 5) + ':1'
        const audio = page.locator('audio').first()
        await audio.evaluate((a) => a.play())
        await page.waitForFunction(() => document.querySelector('audio')?.ended, null, { timeout: 11000 })
        const end = await audio.evaluate((a) => a.currentTime)
        assert(end > 2)
        console.log('PLAYED', i, end)
        await page.locator('fieldset input').first().check()
        await click('提交理解题，进入精听')
        await click(/重听错项/)
        await page.locator('article').nth(1).getByText('听写', { exact: true }).click()
        const input = page.getByLabel('第 2 句听写')
        await input.fill('間違い。')
        await confirm(id, 'draft')
        await pause('listening' + i, '第 2 句听写')
        assert.equal(await input.inputValue(), '間違い。')
        await page
          .locator('article')
          .nth(1)
          .getByText(/播放这句/)
          .first()
          .click()
        await click('提交评分')
        await feedback(id)
        await snapshot('listening' + i + '-result')
        await review(id)
        await click('遮答重做')
        await page
          .locator('article')
          .nth(1)
          .getByText(/播放这句/)
          .first()
          .click()
        await input.fill(i === 1 ? '一つ百円でした。' : '水曜日は休みです。')
        await click('提交评分')
        assert((await feedback(id)).Last.Correct)
      })
    }
    await test('auth', async () => {
      const target = '/lesson/1?level=N5#sentence-1'
      const old = page
      await open()
      try {
        await go(target)
        await page.locator('form input[type=email]').waitFor()
        assert.equal(new URL(page.url()).searchParams.get('returnTo'), target)
        await click('レジ袋')
        await click('中文提示')
        await click('遮住回答，自己说')
        await snapshot('guest')
        await click('查看参考回答')
        await link('/forgot-password').click()
        await link('/login').click()
        assert.equal(new URL(page.url()).searchParams.get('returnTo'), target)
        await link('/register').click()
        const fields = page.locator('form input'),
          password = require('node:crypto').randomUUID()
        for (const [i, v] of ['来访', 'guest@example.test', password, password].entries())
          await fields.nth(i).fill(v)
        await page.locator('form button[type=submit]').click()
        await has('朝ごはんはパンとコーヒーです。')
        assert(page.url().endsWith(target))
        const fresh = await state()
        assert(!Object.keys(fresh.Practice || {}).length)
        await snapshot('auth-return')
        await page.route('**/api/v1/study', (r) => r.fulfill({ status: 401, body: '{}' }), { times: 1 })
        await page.reload()
        await page.waitForURL('**/login**')
        assert.equal(new URL(page.url()).searchParams.get('returnTo'), target)
        await fields.nth(0).fill('guest@example.test')
        await fields.nth(1).fill(password)
        await page.locator('form button[type=submit]').click()
        await has('第 2 句 · 摘录')
        await go('/login?returnTo=%2F%2Fexample.invalid')
        await has('开始练习')
        assert.equal(page.url(), base + '/')
      } finally {
        await page.close()
        page = old
      }
    })
    await test('admin', async () => {
      const old = page
      await open()
      try {
        await go('/words', panel)
        await page.locator('form input').fill('invalid-test-token')
        await click('Login')
        await has('Invalid token')
        await page.locator('form input').fill(env.COAST_KEY)
        await click('Login')
        await page.waitForURL(panel + '/words')
        const input = page.getByPlaceholder('Search kanji, reading, meaning...')
        await input.fill('水')
        await input.press('Enter')
        await has('みず')
        await click('Edit')
        await has('Edit Word')
        await snapshot('admin-edit')
        await page.keyboard.press('Escape')
        await page.locator('dialog').waitFor({ state: 'hidden' })
        await click('+ Add New')
        await click('Save')
        await has('Enter a word or reading.')
        await snapshot('admin-validation')
        await click('Close')
        await page.setViewportSize(size(320))
        await click('Switch appearance')
        await click('Open navigation')
        await snapshot('admin-menu')
        await page.locator('nav a[href="/grammar"]').click()
        await has('〜は〜です')
        await click('Logout')
        await go('/users', panel)
        await page.waitForURL(panel + '/login')
      } finally {
        await page.close()
        page = old
      }
    })
    await test('recording', async () => {
      const old = page
      await open()
      try {
        await login(true, '/speaking?material_id=1', 'denied@example.test')
        await page.context().grantPermissions([])
        await click('开始录音')
        await wait(450)
        assert.equal(await button('停止录音').isVisible(), false)
        await snapshot('microphone-unavailable')
        await click('遮住原文，脱稿说')
        await click('自评 2 星')
        await click('提交')
        const w = await feedback('speaking:1:voice')
        assert(!w.First.Formal)
      } finally {
        await page.close()
        page = old
      }
    })
    await test('legacy-listening', async () => {
      await go('/study?view=item&id=place1')
      await click('原速 · 切至 0.8 倍')
      await page.route('**/study/media.m4a', (route) => route.abort(), { times: 1 })
      await click('播放整条留言')
      await has('播放失败')
      assert(!(await state()).Heard.time1)
      await click('0.8 倍 · 恢复原速')
      await click('播放整条留言')
      await page.getByText('已听完', { exact: false }).first().waitFor({ timeout: 30000 })
      await click('书店')
      await click('只交地点')
      await has('独立答对')
      const first = (await state()).First.place1
      await click('逐句精听')
      await click('第 4 句')
      await click('原速 · 切至 0.8 倍')
      await click('播放')
      await page.getByText('已慢听', { exact: false }).first().waitFor({ timeout: 16000 })
      await click('返回盲听')
      await click('明天早上')
      await click('核对答案')
      await has('辅助答对')
      await page.reload()
      await has('伞在哪里 · 独立答对')
      const saved = await state()
      assert.deepEqual(saved.First.place1, first)
      assert(saved.First.time1.Aids.includes('实际慢听'))
      assert.deepEqual([saved.Due.place1.Day, saved.Due.time1.Day], ['2026-12-22', '2026-12-20'])
      await snapshot('listening-two-targets')
    })
    await test('rating', async () => {
      const old = page
      await open()
      try {
        await login(true, '/words/review?word_id=1', 'lost@example.test')
        await page.getByLabel('输入答案').fill('みず')
        await click('核对答案')
        await feedback('word:1:3')
        const keys = []
        await page.route('**/api/v1/words/1/rate', async (r) => {
          keys.push(r.request().postDataJSON().request_id)
          if (keys.length === 1) return r.abort()
          if (keys.length === 2) {
            await r.fetch()
            return r.abort()
          }
          return r.continue()
        })
        for (let i = 0; i < 2; i++) {
          await click('熟悉')
          await has('评级尚未确认')
          await wait(280)
        }
        await click('熟悉')
        await has('本轮已完成')
        assert.equal(keys.length, 3)
        assert.equal(new Set(keys).size, 1)
      } finally {
        await page.close()
        page = old
      }
    })
    for (const [lesson, pos, word, id, reading] of [
      [1, 2, '学校', 7, 'がっこう'],
      [2, 3, '音楽', 50, 'おんがく'],
    ]) {
      await test('cross' + lesson, async () => {
        await page.setViewportSize(size(lesson === 1 ? 1360 : 390))
        await go('/')
        await link('/lesson?level=N5').click()
        await page
          .locator('a[href^="/lesson/' + lesson + '?"]')
          .first()
          .click()
        await link('#sentence-' + pos).click()
        await has('记原句笔记')
        const source = page.url()
        await page.getByText('记原句笔记').click()
        await page.locator('#note-title').fill(word + ' · 原文')
        await page.locator('form button[type=submit]').click()
        await click('返回课文原句')
        await has('第 ' + (pos + 1) + ' 句 · 摘录')
        await page.locator('a[lang=ja]').filter({ hasText: word }).last().click()
        await link('/search/words/' + id).click()
        await page.getByText('练这个词').click()
        await page.getByLabel('输入答案').fill('やま')
        const key = 'word:' + id + ':3'
        await click('核对答案')
        await feedback(key)
        await snapshot('from-reading-' + lesson)
        await click('遮答重做')
        await page.getByLabel('输入答案').fill(reading)
        await click('核对答案')
        assert((await feedback(key)).Last.Correct)
        await page.locator('.coast-focus a').click()
        await has('第 ' + (pos + 1) + ' 句 · 摘录')
        assert(page.url().endsWith('#sentence-' + pos))
        await page.reload()
        await has('第 ' + (pos + 1) + ' 句 · 摘录')
        await snapshot('back-to-line-' + lesson)
        await go('/mistakes')
        await link('word_id=' + id).click()
        await has('遮答重做')
        assert.equal(new URL(page.url()).searchParams.get('word_id'), String(id))
        await go('/study?view=stats')
        await has('我的材料')
        await snapshot('history-' + lesson)
      })
    }

    await test('oldroutes', async () => {
      const old = page
      await open()
      try {
        await login(true, '/lesson/2#sentence-2', 'history@example.test')
        await has('第 3 句 · 摘录')
        await page.locator('button[title]').filter({ hasText: '收藏' }).first().click()
        await wait(380)
        await go('/favorites')
        await link('/lesson/2').click()
        await has('はじめまして')
        await page.locator('.coast-focus a').click()
        await has('我的收藏')
        await go('/lesson/2#sentence-2')
        await click('翻译练习')
        const answers = [
          '初次见面。',
          '我叫田中。',
          '是东京大学三年级的学生。',
          '爱好是听音乐。',
          '请多关照。',
        ]
        for (const [i, answer] of answers.entries()) {
          const input = page.locator('textarea:visible').first()
          await input.fill(answer)
          await click('提交评分')
          await has('参考译文')
          if (i < answers.length - 1) await click('下一句')
        }
        const saved = await api('lessons/2/translation-progress')
        assert.equal(Object.keys(saved.submissions).length, 5)
        await snapshot('original-translations')
        await go('/grammar/1?quiz=1#quiz-2')
        await has('语境 2')
        await page.locator('#quiz-2 button').filter({ hasText: '勘误' }).first().click()
        await page.locator('dialog textarea').fill('隔离测试 · 核对原题定位')
        await click('提交报告')
        await page.locator('dialog a[href="/errata"]').click()
        const source = await link('/grammar/1?quiz=1').getAttribute('href')
        const original = new URL(source, base)
        assert.equal(original.searchParams.get('back'), '/errata')
        assert.equal(original.hash, '#quiz-2')
        await snapshot('errata')
        await go('/words/review?word_id=2&mode=dictation&plan_slot=early&plan_task=words')
        await has('单词 · 默写')
        await click('翻卡')
        await click('翻面')
        await has('やま')
        await click('默写')
        await page.getByLabel('输入答案').fill('山')
        await click('核对答案')
        const w = await feedback('word:2:5')
        assert.equal(w.First.Result, '辅助')
        assert(w.Path.includes('plan_slot=early'))
        await click('听写')
        await has('原音频不可用')
        assert(!(await work('word:2:4'))?.First.First)
        await snapshot('word-no-audio')
      } finally {
        await page.close()
        page = old
      }
    })
    await test('collision', async () => {
      await go('/words/review?word_id=4&form=3')
      await page.getByLabel('输入答案').fill('にほんご')
      await confirm('word:4:3', 'draft')
      const other = await page.context().newPage()
      await other.goto(page.url())
      const otherCheck = other.getByText('核对答案', { exact: true })
      await otherCheck.waitFor({ timeout: 5000 })
      const keys = []
      await page.route('**/api/v1/study', async (r) => {
        if (r.request().method() === 'POST' && r.request().postDataJSON().Mode === 'answer') {
          keys.push(r.request().postDataJSON().Key)
          if (keys.length === 1) {
            assert((await r.fetch()).ok())
            return r.abort()
          }
        }
        await r.continue()
      })
      await click('核对答案')
      await has('同步中断')
      await click('重试同步')
      await feedback('word:4:3')
      await page.unroute('**/api/v1/study')
      assert(keys.length === 2 && new Set(keys).size === 1)
      await otherCheck.click({ timeout: 4000 })
      await other.locator('[role=alert]').first().waitFor({ timeout: 4000 })
      await other.close()
      const stored = (await state()).History.filter((a) => a.ID === 'word:4:3')
      assert.equal(stored.length, 1)
      assert(stored[0].First)
      await snapshot('deduplicated')
    })
    await test('language', async () => {
      await go('/')
      await click('个人')
      await click('EN')
      await wait(350)
      assert.equal(await page.locator('.coast-head nav a').count(), 4)
      await snapshot('english')
      await click('日')
      await wait(350)
      await snapshot('japanese')
      await click('中')
      await wait(300)
      await go('/search?type=words&q=水')
      await click('即时翻译')
      await snapshot('quick-translation')
      await go('/words/review?word_id=3')
      const input = page.getByLabel('输入答案')
      await input.fill('かわ')
      await input.dispatchEvent('compositionstart')
      await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
      await input.dispatchEvent('compositionend')
      await wait(480)
      assert(!(await work('word:3:3'))?.First.First)
      await input.press('Enter')
      await feedback('word:3:3')
      await go('/study?view=item&id=unknown')
      await has('材料不存在')
      await go('/lesson/2#sentence-999')
      await has('这篇课文没有第')
      await snapshot('unknown-line')
    })
    await test('zero', async () => {
      const old = page
      await open()
      try {
        await login(true, '/', 'queue@example.test')
        await page.setViewportSize({ width: 320, height: 568 })
        await has('开始练习')
        const hero = page.locator('.coast-hero a')
        const inside = async () => {
          const b = await hero.boundingBox()
          assert(b && b.y + b.height <= 568 - 72, JSON.stringify(b))
        }
        await inside()
        await snapshot('short-screen')
        let done = false
        await page.route('**/api/v1/daily-plan', async (route) => {
          const response = await route.fetch(),
            json = await response.json()
          json.data.items = json.data.items.filter((i) => i.key === 'word')
          json.data.completed = done
          if (done)
            json.data.items.forEach((i) => {
              i.status = 'done'
              i.completed = i.goal
            })
          await route.fulfill({ response, json })
        })
        await go('/')
        await has('学一个新词')
        await snapshot('new-word')
        await hero.click()
        await has('记下新词')
        await page.waitForURL(/at=[0-9]+/)
        const pinned = new URL(page.url()).searchParams.get('at')
        const word = await page.locator('h2.prompt').innerText()
        await click('记下新词')
        await feedback('word:' + pinned + ':0')
        await wait(320)
        await page.reload()
        await has('词级评级')
        assert.equal(await page.locator('h2.prompt').innerText(), word)
        await snapshot('before-rating')
        await click('熟悉')
        await page.waitForFunction(
          (w) => document.querySelector('h2.prompt') && document.querySelector('h2.prompt').innerText !== w,
          word,
        )
        await page.reload()
        await has('记下新词')
        assert.notEqual(new URL(page.url()).searchParams.get('at'), pinned)
        await page.route('**/api/v1/words/queue?*', async (route) => {
          const response = await route.fetch()
          await route.fulfill({ response, json: { ...(await response.json()), data: [] } })
        })
        await go('/')
        await has('今天可以收工了')
        assert.equal(await hero.getAttribute('href'), '/study?view=solo')
        await snapshot('empty-queue')
        done = true
        await page.unroute('**/api/v1/words/queue?*')
        await go('/')
        await has('今天可以收工了')
        await snapshot('finished-today')
        await go('/words/review?word_id=3&form=3')
        const input = page.getByLabel('输入答案')
        await page.setViewportSize({ width: 320, height: 320 })
        await input.fill('かわ')
        await input.scrollIntoViewIfNeeded()
        const box = await input.boundingBox()
        assert(box && box.y >= 0 && box.y + box.height <= 320)
        await snapshot('small-input')
        await input.press('Enter')
        await feedback('word:3:3')
      } finally {
        await page.close()
        page = old
      }
    })
    await test('off', async () => {
      await go('/study?view=item&id=v32')
      await has('拼读')
      await page.getByLabel('输入答案').fill('かいさ')
      await wait(500)
      await go('/')
      await has('继续练习')
      await page.locator('.coast-hero a').click()
      assert.equal(await page.getByLabel('输入答案').inputValue(), 'かいさ')
      await go('/lesson/2#sentence-1')
      await has('第 2 句 · 摘录')
      await snapshot('retained-when-' + (env.COAST_HOME_OFF ? 'off' : 'on'))
    })

    const record = await state()
    dump('records', Object.values(record.Practice || {}))
    if (only === 'all') {
      await page.request.post(base + '/api/test/next')
      await go('/study?view=review')
      await has('我的材料')
      await snapshot('next-day')
      const next = await state()
      assert.notEqual(next.Day, record.Day)
      for (const id of ['word:7:3', 'word:50:3']) {
        const item = next.Practice[id]
        assert.equal(item.Due, next.Day)
        assert.equal(item.First.Correct, false)
        assert(item.Last.Correct)
        await review(id)
        assert.equal(new URL(page.url()).searchParams.get('word_id'), id.split(':')[1])
        await snapshot('day-two-' + id.split(':')[1])
      }
      dump(
        'due',
        Object.values(next.Practice || {})
          .filter((w) => w.Due && w.Due <= next.Day)
          .map((w) => w.ID),
      )
    }
    assert.deepEqual(
      results.filter((r) => !r.passed).map((r) => r.name),
      [],
    )
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
