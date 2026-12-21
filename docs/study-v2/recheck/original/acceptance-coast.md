# 日语学习全站改造验收

2026-12-19 · japanese-study-v2 · ca045ad 加本工作区现场改动。仅本地开发与测试。原有未提交内容和测试包保留。没有推送、部署或向共享库导入测试材料。

**结论**　根首页和七个专项已接通。手机宽度、桌面、身份回跳、缺音和服务中断有浏览器证据。原库教材音频、真实语音设备和外部评分仍有缺口，不能把这次结果视为所有端到端条件均已通过。

**结果口径**　60 条入口在三种视口的 180 次检查通过，含 32 条学员、1 条通配、12 条管理、15 个兼容入口。30 组新增浏览器自动用例通过。按要求更广的 H01–H24 逐行判定，5 项通过、19 项部分通过。共收录 256 张改后截图，另有 16 张现场改前截图。自动用例数量不代表完整需求均已满足。

- [改造前清单及代码来源](routes-before.md) · [现场改前截图](before/) · [60 条入口实测副本](learning-review/routes-results.csv) · [24 个场景实测副本](learning-review/journeys-results.csv)
- [需求原表](learning-review/README.md) · [产品交付说明](study-ux/README.md) · [离线原型](study-ux/index.html) · [13 张目标图](study-ux/preview/)
- [实际页面检查](after/routes.json) · [浏览器场景结果](after/journeys.json) · [隔离账号逐项保存结果](after/records.json) · [次日到期 ID](after/due.json) · [测试记录](after/checks.txt)

两份 CSV 保留原列和旧 79 项关联。“正文符合”仅指本次指定参数下的渲染、识别文本、无页面脚本异常和无页面横向溢出。完整操作以场景表为准。原表和 README 与 learning-review.zip 原件逐字节一致。需求方 11 张基线图片在原包 before/，含所列 8 张实测图。为保护原账号没有复制到工程，原 README 的对应图片链接需在原包中打开。

## 共享预览和起点

[今日](http://localhost:35173/) · [单练](http://localhost:35173/study?view=solo) · [原库 N5](http://localhost:35173/lesson?level=N5) · [原篇第 3 句](http://localhost:35173/lesson/2#sentence-2) · [原听力](http://localhost:35173/listening/1) · [空来源选择](http://localhost:35173/translation/practice?mode=free) · [回顾](http://localhost:35173/study?view=review) · [成果](http://localhost:35173/study?view=stats)。管理端在隔离端口运行验证，测试结束关闭，没有另建共享管理服务。

共享 35173 保留原 Vite 进程。中断时本地 API 与数据库未监听，前端代理返回 500。恢复原 tmp/pg 及本地回环 API，再预编译、隔离验证、备份并重载 30081。最后检查 30081/healthz、35173 代理登录和 users/me 均为 200，原本地测试身份一致。未提交共享学习数据。Chrome 新标签首次打开和刷新 /、/lesson?level=N5，登录回跳、站内点击及后退均有正确正文，原库 5 篇。最后一轮 Vite 更新后再验没有错误覆盖层。未复现早先的白屏，不能确定热更新曾引起该故障。

[首次今日](after/today.png) 实点唯一“开始练习”，进入 [语法 1](after/start.png) 的 /grammar/1?quiz=1&back=%2F，题面为「私___学生です」。考试区没有站点导航。/study?view=today 读取同一任务。/study 为单练内的示范读听入口，原库各条业务 URL 仍可直接访问。实测根页到期为 0 时不存在词复习空队列链接。另在独立上下文拦截日目标和队列响应，分别验证 [有新词](after/new-word.png)、[完全无题](after/empty-queue.png)、[已达标](after/finished-today.png)。[服务故障](after/unavailable.png) 重试后到 [原句](after/recovered.png)，401 后 [先登录再回原位置](after/auth-return.png)。

## 三项单独复核

| 问题 | 原因与改动 | 证据和边界 |
|---|---|---|
| 教材 1 缺音 | 元数据指向 /audio/lessons/shadowing-pilot-n5-day.wav。两处本地目录未找到源文件。保留同篇同句，提供重试、原文和重新选材。没有听完就不能提交为独立通过 | 两个端口 Range 请求均 404。[原教材错误](after/no-audio.png)。未代播，原教材仍待音轨。1 篇 3 题仍只算 1 篇 |
| 课文 2 跳样课 | 原详情链接使用裸 /study，缺文章与句号。原篇内提供泛读、精读、查词摘录和同篇听力，回跳携带来源。反馈页返回原句后刷新保持正文 | [第 2 篇手机](after/mobile-lesson.png)、[原句返回](after/back-to-line-2.png)。未配题的其他文章只提供可用动作 |
| E01 错误引用 | 预检遗漏盲听、指定句音频与复练轨道对应关系。按篇、所选句与复练目标验证 allN、lNN、testLN。有效引用保持可用 | TestMaterialTrackPreflight 正反表和原 repro 的 place1、dict01、voice1 均通过。该测试只验证配置，不证明实物音频可播 |

## 两份材料及保存结果

隔离库由现有词库、语法、课文、口语、写作种子和原导入器构建。主测试身份与其他隔离身份分开。每项均从实际目录、搜索、今日或直链起步，再从回顾打开原材料。各两份均测暂停返回、输入或题次恢复、刷新、反馈、重练。跨日使用测试时钟从 12 月 19 日推进到 20 日，未调整机器时间。首次和订正分开保存，辅助、自评、待核验不作独立答对。

本轮联合测试结束时，独立 schema 中共有 53 条 study_attempts、9 条 word_records、5 条 lesson_translation_submissions、5 条 study_profiles 和 2 条 listening_attempts。这些是多个测试身份的表行数，word_records 包含已见状态，不能按此推算评级成功次数。主测试身份 21 项次日到期，七专项共 14 张暂停再入截图，文件名以 -restored.png 结尾。

| 专项 | 真实目标与入口 | 结果 |
|---|---|---|
| 单词 | 搜索 → /search/words/1 水、2 山 → 练这个词 → 回顾 | 认义均独立，拼读分别 [水](after/word1-correct.png)、[山](after/word2-correct.png) 首错后改正。八种入口、六项能力分列。翻卡后默写计辅助。缺音不计听写。新词出队后 [评级前刷新](after/before-rating.png) 保留原词，评级失败可按同一请求重试 |
| 语法 | 今日 → 1 〜は〜です，N5 → 2 〜が好きです／嫌いです → 回顾 | 题号 1、3 首错后改正，2、4 仍错。另从观察语境进入 [时间](after/time.png) 与 [地点](after/place.png)。时间误答 で，地点独立答对 で，时间项未被消除 |
| 阅读 | N5 → 1 私の一日、2 はじめまして → 回顾 | [七時，证据句 0](after/reading1-feedback.png) 与 [三年生，证据句 2](after/reading2-feedback.png) 分别判理解、证据、已读。[第二篇 5 句逐句译文](after/original-translations.png) 另存。无理解题的文章不会套用前两篇题干 |
| 听力 | 听力库 → 6 朝の市場、7 図書館の休み → 回顾 | 两篇均为隔离测试材料。使用本地 Kyoko 合成各自原文，按课文 CLI 导入，隔离测试表附加 market-price、library-day 理解题。实播约 3.949、4.313 秒，误选后重听证据句 1，[百円](after/listening1-result.png) 和 [水曜日](after/listening2-result.png) 听写订正。另查示范留言 [地点与时间](after/listening-two-targets.png) 一项独立、一项慢听辅助，分别 22、20 日到期 |
| 口语 | 口语库 → 1 挨拶の基本、2 自己紹介 → 回顾 | 遮稿、返回、[自评](after/speaking1-result.png) 和重练，3 星及 4 星均非正式分。[权限不可用](after/microphone-unavailable.png) 可继续自评，未将拒绝权限当作成功录音 |
| 翻译 | 原共享测试身份无来源。隔离 POST translation/sources 手工导入，来源列表 → 练习 → 回顾 | 测试材料 1 雨天的约定「明日は雨なので、家で本を読みます。」日译中，2 车站等候「明天下午三点在车站等你。」中译日。[初译](after/translation1-restored.png) 和 [修改](after/translation2-result.png) 分开，无外部评分时待核验 |
| 写作 | 主题列表 → weekend、favorite-place → 回顾 | 保存 [初稿](after/writing1-restored.png)、[修改稿](after/writing2-result.png) 和原写作提交，缺 AI 时待核验，单题练习另验入口 |

H24 两次从 / → N5 → 课文 1 第 3 句、课文 2 第 4 句 → 摘录笔记 → 原词 学校 7、音楽 50 → 拼读 → 订正 → 原句 → 刷新 → 错题本 → 成果。次日回顾再打开 [词 7](after/day-two-7.png)、[词 50](after/day-two-50.png)。未见过的独立变体不足时仍标待核验。完整证据见 records.json 的 First、Last、Due、Read、Original 和 Path，以及复测截图。

## 设计对照

study-ux.zip 共 15 个文件，归档后逐字节一致。Chrome 离线打开 index.html，本地引用图片失效数为 0。评审控件和示范合成音仅留在设计资料内。正式站使用真实题库和统一海岸令牌，朱墨限输入，月夜从外观统一切换。原管理业务单独登录，保留业务表格而非套用学员导航。

| 设计图号 | 实站对照与修正 |
|---|---|
| 01 | [登录与试学](after/R01-1360.png)，注册和重置复用字印、插画和表单。访客不写个人进度 |
| 02、03 | [桌面](after/R05-1360.png)、[手机](after/R05-390.png)。真实主位随账号变化。320×568 首次检查发现按钮下缘在底栏后，已压缩短屏插画并 [重验](after/short-screen.png) |
| 04、05 | [单词](after/word1-mistake.png)，[助词语境](after/time.png)。按实际材料显示六项能力和可用练法，未用示范分数 |
| 06–09 | 两篇题干、干扰项、证据、反馈来自各自文章。[第一篇](after/reading1-proof.png) 和 [第二篇](after/reading2-proof.png) 的正确依据不同 |
| 10–12 | [两考点](after/listening-two-targets.png)、[缺音](after/no-audio.png)、[空来源](after/empty-translation.png)。保留原音频故障提示。缺翻译时可直接导入或改选来源 |
| 13 | [管理词表](after/R36-1360.png)、[校验](after/admin-validation.png)、[320 菜单](after/admin-menu.png)，保留业务密度、英文菜单和原角色导航 |

## 复测与已知限制

- 既有 Makefile 的 web 构建、独立 PostgreSQL 的 make -e test、go build ./...、原 run.sh repro、学员端 742 项和管理端 24 项及两端构建通过。Vite 仍提醒学员端一个 JS 块超出建议体积，压缩后约 666.50 kB，gzip 后 229.56 kB。测试用 DATABASE_URL 与 DATABASE_URL_TEST 指向本地隔离集群的两个不同库，测试名以 _test 结尾，独立 schema 由 internal/testdb 管理。
- 旧 run.sh smoke 原样执行中前端 200 项及相关 Go 包通过。原 browser、reference 在移除双层导航后因旧按钮选择器而中断。未改写同事脚本。用 [临时副本适配器](legacy-recheck.py) 切到新菜单、外观、词级评级和反馈步骤后，TestV2Journeys、TestStudyBrowser 和 TestStudyBrowserHome 通过。适配版中的旧首屏引导改走显式示范入口，部分旧控件断言已改为新流程对应断言。不能宣称原 79 条原样全绿。
- 新增 [实际浏览器用例](../../front/react/scripts/coast-browser.cjs) 与 [隔离服务](../../backend/cmd/server/coast_browser_test.go)。运行需本地 Chrome、Playwright、macOS say 的 Kyoko 语音、Python 3、Go 与隔离数据库变量。可分别设置 COAST_GRID=1 或 COAST_STEPS=all 后执行 go test -tags studybrowser -run '^TestCoastBrowser$' -count=1 -timeout 30m -v ./backend/cmd/server。另用 COAST_HOME_OFF=1 COAST_STEPS=off 验关闭推荐。输出目录由 COAST_OUT 指定。曾有一次已读断言提前匹配“只记已读”，已改为等待精确的已读按钮再读回。
- 180 次为 Chrome 无头视口检查，覆盖 1360、390、320，另有 320×568 首屏和 [320×320 输入](after/small-input.png)。操作测试含真实键盘事件和模拟输入法组合事件。未实测实体手机输入法、VoiceOver、后台播放或设备授权麦克风。没有连接真实外部 ASR、AI、邮件、翻译服务或第三方周测。部分新增教学辅助文案仍为中文。深链与各类收藏、异常、筛选组合按场景抽测，未穷举。未把一篇教材的三道题算作三份听力。
