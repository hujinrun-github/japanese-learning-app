# 日语学习全站改造

当前学习入口是 [今日](http://localhost:35173/)。从单练进入专项与读听自习室，回顾查找历史与续练，成果查看独立首答。见 [第二轮复验](recheck/report.md)、[入口与去向](recheck/routes-results.csv)、[24 个学习场景](recheck/journeys-results.csv) 和 [可复现脚本](recheck/run.sh)。

## V2.0 本地试点历史说明

下文保留原试点上下文，入口和验收结论以最新复验为准。

入口为学习端“基础学习 → 读听自习室”，手机从“更多”进入。原课文、听力和计划页也有入口。先读或先听都可以。已录入两篇样课、海边之约和三个站牌词，未导入新词库。样例难度没有映射到 JLPT。新题用尽时回原句，保留待核验状态。

## 基线和材料

- 开发工作区起点为 `ca045ad`，即远端 master 的 #50。核对时 [#51](https://github.com/hujinrun-github/japanese-learning-app/pull/51) 仍在审阅，头提交 `a2d9acd`。将其学习端改动复用于本工作区，包括登录回跳、访客体验、分时段去重、阅读推荐、笔记入口与词级首轮。后续若该 PR 合入，集成时按提交核对重叠文件。没有合并、推送、修改该 PR 或其他工作区。
- V2 设计包的音频、切点、题目与插画已转成项目资源。题目在 `internal/module/study/catalog.json`，服务端编译嵌入。插画与合成示范在 `front/react/public/study/`，读听连续轨为 `media.m4a`。正文、留言和换题共 26 个区间，单位毫秒。第一个数字按快钟正文、留言、换题、蓝伞正文、留言、换题排列，第二个数字为从 0 起的句号。浏览器展示从 1 开始。考点由 target 指定，情境重用由 fact 与 family 指定。图书馆只算整题，检票口与面包店分别验证各自地点。
- 自动 setup 失败时仓库文件和 Git 引用完整。默认 PATH 没有 npm、PostgreSQL，初始也没有本地连接配置。未取得初始化器的完整错误日志，不能认定它的首个失败原因。此次用本机 Node 22、工作区临时 npm 和独立 PostgreSQL 19 在回环地址运行，预览库和测试库分开。未使用项目默认端口，也未清空其他实例。临时依赖与本地配置均被忽略。

若在本次工作区续跑，独立实例位于被忽略的 `tmp/pg`。仅当这个目录与对应工具仍存在并确认 55691 端口空闲时，可在仓库根目录运行以下命令。只绑定回环地址，使用完毕停止本实例。其他工作区按下一节使用自己的 PostgreSQL。

```sh
export PATH="$PWD/tmp/npm/bin:$PATH"
pg_ctl_bin=tmp/node_modules/@embedded-postgres/darwin-arm64/native/bin/pg_ctl
"$pg_ctl_bin" -D tmp/pg -l "$PWD/tmp/pg.log" -o "-p 55691 -h 127.0.0.1 -k /tmp" start
# 结束本地验证后执行
"$pg_ctl_bin" -D tmp/pg -m fast stop
```

## 从干净工作区运行

准备 Go 1.24 以上、Node 22、npm、PostgreSQL 与 pg_trgm。按 `.env.example` 在忽略的 `.env.local` 提供 DATABASE_URL、DATABASE_URL_TEST、APP_TIMEZONE。先创建空的本地应用库。测试库需以 _test 结尾或包含 _test_，且与应用库不同。只给本地集成角色必要的建库、建 schema 和扩展权限。正式运行另配 JWT_SECRET。不要套用现有生产连接。

```sh
npm ci
npm --prefix front/react ci
make web
make lint
make test
npm --prefix front/react test
npm --prefix front/react run build
make test-study-browser
```

浏览器用例需要已安装的 Google Chrome。该目标通过 studybrowser 构建标签启动独立 schema、临时 HTTP 服务和 Vite，注册本地测试用户，写入本目录的 screens。注入的固定时钟与跨日动作只存在于测试二进制。常规服务取计划时区和服务器实时时间，界面无快进、重置和预置待办。浏览器截图使用 Chrome 视口，不能替代实体设备。

独立终端分别运行 `make run MAIN_PORT=37491 LEARNER_PORT=37492` 和 `LEARNER_API_URL=http://127.0.0.1:37491 npm --prefix front/react run dev -- --port 37492 --strictPort`。若端口占用请换一对空闲端口。访问 http://localhost:37492/study 。不要为此运行 kill-ports 或 start-all。真实录音需要 localhost 或 HTTPS，在浏览器本地回放，切题、后台与离开后清除。

## 迁移、开放和回退

1. 先备份并在隔离库演练。检查旧账号课文翻译末句、收藏、词级到期、日期、计划时段及历史计数。保留原记录，不从词级熟练度推断分项能力。
2. 新增迁移 032 建立版本目录、按账号的进度、命令回执及首答唯一索引，并扩充错题类型。033 在原收藏视图上追加版本化原句入口。服务启动按原迁移锁和校验和执行，不改旧文件。预览用 `go test ./internal/module/study -run TestCatalog`，首个启用的服务在校验通过后原子写入目录。重复启动不会增加题目。换版需提升 revision 并保留旧媒体、情境标识和原句标识。已建档用户继续按原版本读取，不能直接替换旧音轨或同版本内容。
3. 本地默认打开。首批关闭新入口时构建前设 `VITE_STUDY_V2=off` 和 `VITE_STUDY_HOME=off`，服务端启动前设 `STUDY_V2=off`。Vite 开关变化需重启开发服务器或重建静态包。先开服务，再开放自习室。保持首页开关关闭仍可从原详情、回顾进入。当前自习室、能力和整课共用总开关。首页单独开放前重测登录、时段去重和原评级。
4. 发生账号串读、首答漂移、重复计量或录音越界时先关闭首页，再关闭学习入口和新接口。保留 032、033、旧表和全部新记录，不触发逆向 DDL，不重放 rate、手动打卡或提交。恢复同版本后先复核回执、首答、错题、原词量、历史翻译、收藏与日历，再开入口。错误判分版本须先按历史记录离线核对影响范围，本次没有自动改写历史日期的修复任务。
5. 试点前由内容负责人核验音轨授权、停顿、人名、数字与切点。补充未见材料后按第 2、7 天分别观察读听陌生题首答分子和分母，记录目标进入时间、退出、播放失败、回访和最早逾期。现在的试点数据不能证明长期学习效果。

## 记录和证据

- `GET /api/v1/study` 读取当前账号，`?summary` 返回入口需要的项目。POST 使用 Key、Revision、Version 和 Op，服务器按账号锁定、校验同键内容，在同一事务写入首答、错题、断点、排程和回执。日历沿用已有学习历史，手动打卡单列。已见情境和实际播放记录按考点合并。服务端不信任浏览器给出的正确率或到期日。播放证据来自浏览器事件，无法证明外放设备是否真的出声。
- [79 项验收结果](acceptance.csv) 记录规则、实现位置、可复跑用例、结果和局限。[快钟首答](screens/first-answer.png)、[纠正后](screens/corrected.png)、[新浏览器续练](screens/mobile-resume.png)、[次日回顾](screens/next-day.png)、[单独复核地点](screens/verified.png)、[局部慢放](screens/slow-partial.png)、[拼读定位](screens/spelling.png)、[课程](screens/course.png)、[小测](screens/quiz.png)与[成果](screens/progress.png)均来自本地应用。

## 2026-12-19 本地核验

本次逐项复核 79 项，72 项在本地证据范围内通过，7 项尚未完成真机验证。CSV 保留原始编号和预期，增加设计页、实现位置、实测记录及正式验收补充。代码路径相对仓库根目录，截图路径相对此目录。通过的证据包括服务端表格测试、隔离 PostgreSQL 集成测试、实际 Chrome 和 React 测试。单元测试只能证明列出的规则。跨日由测试服务注入时钟，跨端用两个互不共享浏览器存储的登录上下文模拟。长期效果尚无实测数据。

| 阶段 | 已核对的行为 | 复核入口 |
| --- | --- | --- |
| T0–T1 | 031 版先写入旧评级、收藏、计划、手动打卡和部分译文，再升级两次。原进度、日期和目标保留，未创建假待办 | [迁移](../../internal/data/postgres/study_migration_test.go) · [服务端](../../internal/module/study/study_test.go) |
| T2 | 快钟首答地点错、时间独立对，改正不覆盖。关页后新登录从旧课文回顾进入。次日独立通过检票口新题只解除地点提醒 | [首答](screens/first-answer.png) · [窄屏恢复](screens/mobile-resume.png) · [验证后](screens/verified.png) |
| T3–T4 | 26 个区间、逐句听写漏音、切句、切倍速、模拟麦克风、词典加载失败恢复、八种单词练法和旧评级重试 | [局部慢放](screens/slow-partial.png) · [月夜翻卡](screens/night.png) · [读音差异](screens/spelling.png) |
| T5 | 七专项走完，语法观察不计分，转告与回信保留初稿。课内词块支持点选、拖动、撤回和键盘。看过改约后在新登录上下文换其他留言 | [课程](screens/course.png) · [浏览器用例](../../front/react/scripts/study-browser.cjs) |
| T6 | 首页单独启用，测试账号保存同一任务的早晚时段，恢复原草稿。首答率为 1/3。安静版小测 2/2，慢听版 1/2，自评单列 | [首页](screens/home.png) · [首页用例](../../front/react/scripts/study-home.cjs) · [成果](screens/progress.png) |
| T7 | 两端并发、跨午夜重试、账号隔离、旧译文重评、分页、401、草稿超时、媒体失败及开关往返 | [回退](../../backend/cmd/server/study_rollback_test.go) · [测试摘要](verification.txt) |

### 仍待核验

- A02、A03、B17 需要实体手机触控、日语输入法候选确认与软键盘遮挡检查。Chrome 已执行合成组字事件、拖动、撤回和回车。
- B15、D08、D11 需要实际麦克风和扬声器，逐项试许可弹窗中离开、录至上限、快速切句、切后台及原口语评分。Chrome 使用模拟声源核对本地回放、删除、切题与请求类型。另一个无权限上下文走口头自评。没有采集使用者的真实声音。
- E05 需手机 Safari、Android Chrome、内嵌浏览器与读屏复核。320、390、720、1100、1360 为 Chrome CSS 视口宽度。
- 现有日英导航跟随界面语言，样课提示及教学说明以中文为主。新材料只覆盖两篇读听、一课与三个站牌词，素材用尽不会自动升级。内容扩充和实体设备复核仍是试点准备工作。
- Go 主回归另有 7 项既有测试跳过。6 项依赖未随库提供的 shadowing-pilot-n5-day.wav，1 项需 all_note 的隔离接收端。学习端构建仍报告 kuromojin 的 path 外部化与大于 500 kB 的脚本包。未配置真实 ASR 和 AI 服务。
