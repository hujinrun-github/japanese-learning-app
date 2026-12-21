# 数据准备和证据读取

## J0 空号与命令

按 [入口](README.md) 启动 manual，在它打印的地址用全新无痕窗口注册。建议用 `case-编号-分支@example.test`、任意测试昵称和临时随机密码。甲乙代表同一账号的不同浏览器上下文，丙为另一注册账号。除明确承接前例外，每支从空号开始。GET 的 Day 记为 D，起始 D=2026-12-19（UTC 10:00）。D+1 表示次一计划日。仅测试服务的学习模块注入时钟，旧评级及旧计划使用真实当前 UTC 日期。

浏览器开发者工具 Network 勾选保留日志并筛选 study。阅读响应的 data，首次完整 GET 应有 Revision=coast-2、Version=0、First 和 Due 为空对象、History 为空或 null、Plan.First=true。先记录这些快照。在同一临时来源控制台可用下面的辅助函数。仅限自己启动的隔离测试页面，不要复制真实令牌。前后端分支分别用新号，避免 API 人工提交与页面的本机版本相冲突。

```js
async function localCall(path, method = 'GET', body) {
  if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') throw Error('只允许测试回环地址')
  const r = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Study-Case': 'local',
      Authorization: 'Bearer ' + localStorage.getItem('token') },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  if (r.status === 204) return
  const data = await r.json()
  if (!r.ok) throw Error(r.status + ' ' + data.code + ' ' + data.message)
  return data.data
}
const view = () => localCall('v1/study')
async function packet(op) {
  const {Revision, Version} = await view()
  return {Key: crypto.randomUUID(), Revision, Version, ...op}
}
const post = cmd => localCall('v1/study', 'POST', cmd)
const act = async op => post(await packet(op))
const answer = (ID, Answer, Method='选择') => ({ID, Answer, Method})
const play = (Track, End, Rate=1, Start=0, Complete=true) => ({Track, Start, End, Rate, Complete})
const advance = () => localCall('test/next', 'POST')
const preset = name => localCall('test/plan/' + name, 'POST')
const preferences = async patch => act({Op:'prefs', Prefs:{...(await view()).Prefs, ...patch}})
console.log(await view())
```

普通 POST 成功 200，data 是新整数版本。重新 GET 才返回完整业务状态。省略 Revision 返回 400 BAD_COMMAND；错误 Version、旧目录、同键换内容或无效业务动作返回 409 STUDY_CONFLICT；缺令牌返回 401。重试用完全相同的 packet，不能调 act 造新 Key。测试用 `/api/test/*` 只存在于 TestV2Journeys。每次刷新后重贴函数。页面与 API 交替操作时等待上一请求写完，API 改动后先刷新。

| 总表写法 | 对应调用及判据 |
|---|---|
| open、draft、help | `await act({Op:'open', ID:'v32'})`，`await act({Op:'draft', Inputs:[answer('v32','かい','键入')]})`，`await act({Op:'help', ID:'v32', Text:'提示'})`。未提交不加正式题数。读文章帮助用 Book=0 或 1 和 Text=精读 或 回看正文。 |
| P(轨道,倍率) | 对应 `await act({Op:'audio', Plays:[play('all1',11090,1)]})`，完整段从 0 开始，单位毫秒。媒体渲染只能由真实页面验证。其他轨道见 [矩阵](listening.md)。 |
| submit 与 retry | `await act({Op:'submit',Inputs:[answer('place1','书店')]})`。两题用同一 Inputs 数组。重做额外传 Mode:'retry'。揭晓用 `{ID:'v30',Answer:'',Reveal:true}`。正误、排期和帮助只看服务端返回。 |
| compare 与自评 | `await act({Op:'compare',Inputs:[answer('reply','西口で会おう','键入')]})`，再 `await act({Op:'submit',Inputs:[{ID:'reply',Answer:'会用',Method:'自评',Final:'うん、十時に西口で会おう！',Checks:[true,true,true]}]})`。未勾满用需练。 |
| start、next、end | `await act({Op:'start',Mode:'today',Queue:(await view()).Plan.List})`，完成当前题后 `await act({Op:'next'})`，提前结束用 `await act({Op:'end'})`。整组队列见下表。 |
| bookmark、note | `await act({Op:'bookmark',Book:0,Mark:{...(await view()).Books[0],Sentence:8}})`，`await act({Op:'note',ID:'r08',Text:'仍然'})`。Sentence 与 Pos 从 0 计，页面句号从 1 计。 |
| prefs 与 J+ | `await preferences({Minutes:3,Quiet:true})`。再执行 `await advance(); location.reload()`，本实例所有账号的 V2 时钟加一天，其他服务不变。多天用循环逐次 await。 |

### 课程和素材

| Mode | Queue，按顺序逐题做再 next |
|---|---|
| module0 / module2 | invite,bag / observe,action,exist，观察直接下一题 |
| module1 | v00,v01,v02,v10,v21,v32,v40,v52,v60 |
| module1quiet | v00,v01,v02,v10,v32,v52,v60 |
| module3 / module4 | west,hour / speak。已暴露时服务端可替换成 altPlace,altTime |
| module5 / module6 | tell,build / reply |
| quiz | hear,qpart,qreply。安静时首项改 text |

八种词练法按 v 加两位数字编码。十位 0 到 7 依次新词、认义、听辨、拼读、听写、默写、运用、翻卡。个位 0、1、2 为東口、西口、改札口。快钟书号 0，蓝伞 1，题干、候选原文、音段和变体均可对照 `internal/module/study/catalog.json`。不导入新词库。

## 固定场景

- **J计划**　仅在新号注册进入 /study 且未执行写命令时运行 `await preset('budget'); location.reload()`。替换参数即可。budget 为昨日练过、今日 v32/day0/exist/reply 到期，成本 1/2/2/3。quiet 为上述前两项，sound 仅 day0。gap2、gap3、gap5 的 LastPractice 为 D−3、D−4、D−6，四项同预算号；empty5 同 gap5 但无到期。early 只预置 commuteExtra 的 extra 为 D+7、Stage=2。重复预置返回 409。这里仅构造排程前置，无伪造的首答、成绩或错题，适用于今日和预算页，不用于核对历史。点今日查看；如需有历史的账户用下述真实提交。
- **J双错**　新号原速听完蓝伞，车站、今天晚上双交。后端等价输入为 `await act({Op:'submit',Plays:[play('all1',11090)],Inputs:[answer('place1','车站'),answer('time1','今天晚上')]})`。预期两个 D+1 弱项。地点单错时第二项改明天早上，时间仍 D+3。**J空尽** 继续 `await act({Op:'submit',Plays:[play('testL1',6895)],Inputs:[answer('voice1','面包店')]})` 再 J+。若慢听用 0.8，若首答错改选学校。仅第一支清地点。
- **J双交失败**　把 J双错 的第二个 Answer 改为空格。409 后查询 Version、First、Aids、Heard、Due、History 均同初始。修正第二项为明天早上后重发，首次失败未占 Key。见 TestV2RejectedPairIsAtomic。
- **J并发**　精确分钟使用 api 模式的 TestV2LostResponseAtPlanMidnight。上海计划保存于 study_plans.plan_json.timezone，服务默认 UTC。甲乙先取版本 0，甲附完整播放提交车站，测试端丢弃 200 的回执内容，数据库先确认已写入。时钟只推进 2 分钟，乙旧版改书店冲突，甲原包两次取回 1。再对照同键不同内容和丙账号。真正同时写由 TestStorage 另测；浏览器丢响应使用 reference 中 route.fetch 后 route.abort。人工复现冲突可在两上下文打开同一题，甲先完成提交，乙保留旧页提交。若乙先在 draft 收到冲突，记录触发动作，不视作 submit 冲突证据。
- **J词**　browser 中 wordQueue 注册新号，在独立库预置改札口 id=1、next_review_at 为真实 UTC 现在减 2 天、updated_at 减 3 天。manual 可用 `await localCall('test/due','POST')` 一次，然后按 study-journeys.cjs 的 wordQueue 将 PUT 计划块中 api 替换为 localCall 执行。旧计划用真实当日、早间 morning/words、N5、目标 1。V2 拼读答错后 J+。旧任务不随 J+ 转日。测试使用 3 次同键评级，第一次请求未送达，第二次已经写入但响应被丢，第三次正常重放。达标后再从已复习的原卡开启加练，检查同日同词去重；该延伸需另测。
- **J听写**　快钟 dict01 正文为「駅の前じゃなくて、海の見える喫茶店で会おう。」。有效混写「えきのまえじゃなくて、海のみえるきっさてんで会おう」，反例将 で 换 に 或 駅 换 液。词典拦截只在新浏览器上下文首次加载前启用。断网时确认页面仍可见原输入，恢复网络后重新载入词典。
- **J旧浏览器**　reference 中 study-browser.cjs 用首页关闭的独立测试库，study-home.cjs 用首页打开的另一个库。前者新设备为第二个浏览器上下文。manual 也有 /lesson/1 两句测试课文。早晚场景按 study-home.cjs 使用实时 UTC 当日和同名 listen 任务，早晚槽分别 morning/evening，勾选互不影响。
- **J旧、J大库**　api 模式 TestStudyUpgradeFrom031 在临时 schema 迁移至 031，植入旧记录并连续升级两次，测 5000 词、队列 12 到期加 8 新词、三页 offset 0/2000/4980 各 20。候选读 ≤3，合计 ≤12 且不比 031 多。TestPostgresLessonSentenceTranslation 另验真实接口。手工分页可在空号逐一对 v10、v11、v12、v20、v21、v22、v30、v31、v32、v40、v41 提交 Answer=错，依次读取 mistakes 的 page=1、2 和 size=10，预期 10+1 且无重复 ID。
- **J档、J坏轨**　TestHistoryIsolationAndArchive 在私有 schema 复制 archive、改旧标题、关联旧账号。TestCatalog 和 TestV2ReproMissingRecording 在 Go 内存副本注入坏样本。后者分别设 place1.Track=missing-blind、dict01.Track=missing-line、voice1.Track=testL9，不改仓库目录文件、不发布。
- **J日历**　TestPracticeDayAndManualCheckIn 固定 12 月 19 日 v32 答对、20 日 gateRead0/1 提前、21 日仅手动，TestMonthlyCheckInsHTTP 另验日期边界。周一为新周，20 日周日和 21 日周一的周计数不可直接相减。
- **J开关**　reference 和 CASE_HOME=off manual 验证首页关闭时旧详情仍能进回顾。TestStudyRollback 将服务端 STUDY_V2 按 off/on/off/on 重建，关时接口 404。关闭全部前端入口须在单独前端测试副本启动前设 VITE_STUDY_V2=off、VITE_STUDY_HOME=off，检查 /study、详情和旧入口后恢复同版。该分支未在浏览器实跑，manual 默认强制打开总入口。

## 判定和持久化

过滤 History 时先看 First、Formal、Result、Self、Quiz、New、Early；正式分子只取 Formal 且 Result=独立。首次正式错答仍在分母。Last 可以变，已锁定的 First 不能被重做覆盖。Due 使用 Target 作键，比较 ID、Day、Stage、Weak、ResolvedBy；排期日期与撤下置顶须分别检查。完整 GET 的 History 取近 30 天，summary 只供入口，不含完整首答。打开或保存草稿可以递增版本，不能据版本增量推算答题次数。

自动化 SQL 从与处理器相同的 testdb 连接执行。查库参考如下，$1 绑定本次账号 ID。只允许在本轮临时 schema 内执行，不用默认 psql 搜索路径。

```sql
SELECT revision, version, state->'Due', state->'First' FROM study_profiles WHERE user_id=$1;
SELECT request_key, version, event->>'Op' FROM study_commands WHERE user_id=$1 ORDER BY version;
SELECT item, day, first_try, result->>'Formal', result->>'Result', result->>'Due'
FROM study_attempts WHERE user_id=$1 ORDER BY id;
SELECT item_key, wrong_count FROM mistakes WHERE module='study' AND user_id=$1;
SELECT word_id, jsonb_array_length(review_history_json) FROM word_records WHERE user_id=$1;
SELECT study_date, slot_id, task_id FROM study_plan_task_completions WHERE user_id=$1;
```

检查日归属以 study_attempts.day 和 First.Day 为准。accepted_at 是数据库系统写入时间，不随测试时钟偏移。进程退出后 schema 自动回收，复测以日志中的断言、同轮 GET 和页面证据为准。
