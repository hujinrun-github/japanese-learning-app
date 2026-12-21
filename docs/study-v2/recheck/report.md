# 全站学习改造 · 第二轮复验

2026-12-19，本地 japanese-study-v2 工作区，基线 ca045ad 及原工作区改动。未推送或部署。

[60 个入口及实际去向](routes-results.csv) ｜ [H01–H24 逐项结果](journeys-results.csv) ｜ [自动测试摘要](checks.txt) ｜ [保存记录](after/paths/records.json) ｜ [次日清单](after/paths/due.json) ｜ [追加验证的读回值](after/review/recheck.json)

**结论**　按原表指定操作与现有证据，21 项通过，H07、H08、H20 部分通过。60 条路径在三种视口的 180 次渲染检查通过。51 条路径另有关联的交互证据，管理端 R37–R45 逐页核对入口和显示，未逐模块提交修改。不能由页面能显示推断每个业务都通过。

**仍未通过的环节**

| 场景 | 唯一未闭合环节 | 能确认的边界 |
| --- | --- | --- |
| H07 | 原库《私の一日》的原始录音不可取得 | 35173 和 30081 的原 WAV 请求均 404。缺音退路已验，6/7 的播放结果限隔离材料 |
| H08 | 实体录音至外部正式评分的端到端链路未验 | 浏览器模拟音源、拒绝、清除、自评与主动送评 503 已验。没有外部识别结论 |
| H20 | 实机输入和辅助技术操作未验 | 有真实浏览器键盘、组合输入事件、缩短视口、权限与后台模拟。无实体日语输入法、拖动、设备播放与后台、VoiceOver 或 TalkBack 完整答题记录 |

未向外部邮件、语音、AI、周测、翻译或笔记服务发起请求。未将模拟录音当作正式成绩。英语和日语切换核验覆盖导航、设置、练习、弹窗及辅助提示，教材、例句、用户输入和原始内容照录。管理端保留英文操作。未做所有来源内容的语言质量评审。

## 原址与隔离边界

从 [今日](http://localhost:35173/) 进入，主操作来自当前账号可执行的任务。[第 2 篇第 2 句](http://localhost:35173/lesson/2#sentence-1) ｜ [语法 1](http://localhost:35173/grammar/1?quiz=1) ｜ [第 4 道短题](http://localhost:35173/writing/questions?question_id=4) ｜ [待续](http://localhost:35173/study?view=pending) ｜ [原音缺失](http://localhost:35173/listening/1?sentence=1) ｜ [未识别路径](http://localhost:35173/unknown?q=home)。

共享前端 35173、原数据库 55691 保持原进程。两次服务端修正均预编译、保留前一版本，核对进程所属、空闲连接与数据库无活动操作后，只重载回环 30081。最终 healthz、经前端代理原测试身份登录、users/me、按编号读题均成功，题目未返回答案。Chrome 新标签、刷新、登录回跳、站内点击、后退检查 / 和 /lesson?level=N5，标题与正文相符，无错误覆盖层。没有重现旧白屏，无法归因于热更新。共享库未新建用户、灌入测试数据或提交练习。

**实际操作与截图均取自隔离测试库**。同源种子含水 1、山 2、学校 7、音楽 50，语法 1/2 与题 1–4，课文 1 私の一日、2 はじめまして，口语 1 挨拶の基本、2 自己紹介，写作 weekend 和 favorite-place。听力 6 朝の市場、7 図書館の休み为本地离线 Kyoko 合成各自文本、经教材导入器装载的两份测试数据。两次实播约 3.95 和 4.31 秒。未补入共享库，未替换原音。翻译通过本地来源导入接口建立，paths 组 1 雨天的约定、2 车站等候，review 组等义与漏否定、收藏和嵌套查阅另建来源。各组数据库相互独立，具体 ID 以对应 JSON 为准。翻译库来源沿用原系统的共享内容语义，另一用户能读题面，不能读前一用户的答稿或笔记。

## 按问题对照界面与持久化

下表“前”取自首轮同路径或同状态截图，均为隔离身份。更早的改前检查见 [原需求表与基线](../learning-review/README.md)。[设计图 01–13](../study-ux/preview/) 已按原层级归档，离线原型由首轮验证。正式页面未引入评审控件或评审音源。

| 场景 | 前 | 本轮动作与结果 |
| --- | --- | --- |
| 设计 01–03，今日 | [R05](before/R05-1360.png) | [桌面](after/grid/R05-1360.png)、[手机](after/grid/R05-390.png) 只有一个开始主项。到期数、今日目标和自建计划分开。[N5 默认](after/review/n5-plan.png) 与 [可选 N2](after/review/optional-n2.png) 仅填表，保存才创建。[有计划](after/review/with-plan.png)、[零到期有新词](after/paths/new-word.png)、[达标](after/paths/finished-today.png)、[R09](after/grid/R09-320.png) 分开判定 |
| 设计 04，六格和次日 | [R52](before/R52-320.png) · [7](before/day-two-7.png) · [50](before/day-two-50.png) | 能力名称和状态在 [320](after/review/abilities-320.png)、[390](after/review/abilities-390.png) 分行。[学校记录](after/review/history-word-7.png) → [遮答](after/review/retry-word-7.png)，[音楽记录](after/review/history-word-50.png) → [遮答](after/review/retry-word-50.png)。刷新后无读音或昨日错误，跳过 → 回顾 → 重进 → 订正。重进时到期日未动，提交后首答不变，Last.New 和 Last.Formal 都为 false |
| 设计 05，语法 | [开始](before/start.png) · [R11](before/R11-1360.png) | 根页实际点击 [开始练习](after/review/today.png) 到 [补句](after/review/start.png)，题名前不显示词形。展开 [查词例句](after/review/help-dialog.png) 后仅同考点记帮助。助词示范另测 [时间](after/paths/time.png) 与 [地点](after/paths/place.png) |
| 设计 06–09，精读 | [夜间旧卡](before/night.png) · [窄屏搜索](before/R19-320.png) | [同状态月夜](after/review/night.png) 正文纸面使用 #1C3548，查词和勘误可见。[320](after/grid/R19-320.png) 使用顶部搜索。两篇均可先读正文再收起答大意。提交依据前不选中句子、不给正误或首答，[第一篇](after/review/proof1.png) 和 [第二篇](after/review/proof2.png) 提交后分别核对句 0 和 2 |
| 设计 10–11，缺音 | [旧推荐](before/R13-1360.png) · [旧控件](before/no-audio.png) · [旧跟读](before/R20-320.png) | [目录](after/review/listening-catalog.png) 缺源篇从默认推荐移除。[教材](after/review/no-audio.png) 无假播放器。[跟读](after/grid/R20-320.png) 重试和学习原文为两个控件，均点击，未写听力首答。临时 [503](after/review/temporary.png) 重试后[同篇可播放](after/review/retry-available.png)，保留 sentence=1 |
| 设计 12，翻译和写作 | [筛选](before/R26-320.png) · [写作](before/R16-1360.png) | [空库就地导入](after/paths/empty-translation.png)，键盘选 [最后筛选](after/review/filter-320.png) 后 [恢复草稿](after/review/nested-return.png)。[写作](after/grid/R16-1360.png) 保留原体裁。[短题首错](after/review/R17-wrong.png) 对照 [重练得分](after/review/R17-right.png) |
| 设计 13，管理词表 | [浅提示与混合语言](before/R36-1360.png) | [日间](after/review/admin-day.png) 提示文字 #506A6D，[夜间](after/review/admin-night.png) 使用主题令牌。保留英文菜单、管理角色和原业务密度。[移动第二页](after/review/page-two-mobile.png) 与 [校验](after/paths/admin-validation.png) 均实操 |
| 异常目标与暂停 | [旧 R33](before/R33-1360.png) · [旧 R59](before/R59-1360.png) | [未知 URL](after/review/unknown.png) 不吞目标，登录回跳仍见无效路径提示，可返回今日。[待续](after/review/pending-run.png)、[草稿](after/review/pending-draft.png)、[空](after/review/pending-empty.png) 逐一点击。结束未交题不补完成，原草稿保留 |
| 认证和来源 | [缺参数](before/R04-1360.png) · [原句回链](before/R57-390.png) | R04 [缺失](after/review/reset-missing.png)、[过期](after/review/reset-expired.png)、[合法](after/review/reset-valid.png) 三态。只用隔离短期凭证，合法重置后实登。R57 [r01 → 句 1](after/review/source-line.png) 核对保存位置、选中属性及返回回顾 |

**首答判定**　首轮标题曾直接暴露词形，旧记录未回填。对新账号，review/grammar 在今日与语法列表进入两组原题。1:1、1:2 未看提示，2:3、2:4 事先展开完整例句。四题 Formal 都为 true，只有前两题为无辅助正确，界面 [2/4](after/review/grammar-ratio.png)。review/singlehint 只提示 1:1，1:2 不受影响，[1/2](after/review/one-hint.png)。review/lookup 从原句查水、转完整搜索再回原句，另在语法题搜索并打开讲解，刷新后保存 2:3 和 2:4 的帮助，未生成首答。review/totals 的错答、辅助正确、独立正确、订正、自评分列，近 [7 天](after/review/stats-7.png) 与 [30 天](after/review/stats-30.png) 都为 1/3。

**本轮新增修正**　写作短题原先总从随机五题中查找，刷新可能丢题。现在按 question_id 取题并去掉答案，缺失时停止并给重新选材。键入题沿用原精确判分，不再强制长文修改。设置页选择无凭据同步目标时，三个状态查询共享的 updated_at 在连接多表后有歧义。已限定 st 列，并为按笔记、外部页、列表的查询添加 PostgreSQL 回归。选择本地空凭据配置、改变音量和主题、跨页返回后，配置未变。没有点击测试连接或推送。新建笔记保存刷新可回到第 2 篇第 2 句。

## 测试迁移和复现

[原表与上一版脚本](original/) 在工作区原样保留。两份含固定测试口令的历史脚本只在本地留存，附件仅列出其校验值。正式脚本注册时动态生成一次性测试口令。旧的临时适配脚本已经停用。正式执行使用当前工作区脚本，[原测试包](../../testing/japanese-study-v2/README.md) 的入口、79 项定义、引用和操作意图保留。两份结果表分别保留原始前五列和前八列，包括原 A–G 关联号。原 79 条是需求和检查索引，其中有设备模板和人工步骤，不能写成 79 项全通过。

| 原操作 | 当前正式脚本中的操作 | 保留的检查 |
| --- | --- | --- |
| 旧壳内按钮、首页、回顾与续练 | [study-navigation.cjs](../../../front/react/scripts/study-navigation.cjs) 通过可见主导航或移动栏选择目的地，专注态先暂停 | 返回来源、原题输入、时段、唯一首项 |
| 原首页“开始学习”及旧课入口 | [study-home.cjs](../../../front/react/scripts/study-home.cjs) 在今日续 v32。[study-journeys.cjs](../../../front/react/scripts/study-journeys.cjs) 在单练选择原场景，按实际入口开始 gateRead0 | 草稿、首答、计划日、空题、订正和跨日重进。旧样课通过显式入口进入 |
| 旧主题类、拼读 placeholder、词级“有印象” | [study-browser.cjs](../../../front/react/scripts/study-browser.cjs) 检查根元素月夜和海岸、输入光标与值，用输入标签和“熟悉”评级 | 保留 IME、重发键、评级一次、丢响应、独立率、重做、七专项与语音边界。朱墨仅局部输入 |
| 容易只靠关键词通过的页面 | [coast-browser.cjs](../../../front/react/scripts/coast-browser.cjs) 先检查路径、文本、溢出和脚本异常，再由 [coast-review.cjs](../../../front/react/scripts/coast-review.cjs) 操作并读回 | R04、R09、R33、R57、R59 以及答案揭示、旧链接和跨账号单独判定 |

**执行环境**　macOS arm64，Go 1.27.5，Node 24.24.0，PostgreSQL 19，Chrome 159，Playwright，Python 3 及系统 Kyoko 离线语音。依赖与词典已在原工作区。以下从仓库根运行，不会将学习测试指向共享预览。新脚本通过内部测试库独立 schema、Unix socket 数据库与回环 HTTP 服务运行，用完只关闭其新建的实例。原命令按同事文档指定本机工具路径。

```bash
export PATH="$PWD/tmp/npm/bin:$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
if [ -x "$PWD/tmp/node_modules/@embedded-postgres/darwin-arm64/native/bin/initdb" ]; then
  export PG_BIN="$PWD/tmp/node_modules/@embedded-postgres/darwin-arm64/native/bin"
fi
R=docs/testing/japanese-study-v2/run.sh
python3 docs/testing/japanese-study-v2/check.py
bash "$R" smoke
bash "$R" browser
bash "$R" reference
bash "$R" repro
for stage in review paths grid off
do
  bash docs/study-v2/recheck/run.sh "$stage"
done
```

新脚本也支持 [run.sh all](run.sh)，单阶段结果在首次输出的 Evidence 路径下。部署版本和共享服务不承担测试数据写入。[隔离服务代码](../../../backend/cmd/server/coast_browser_test.go) 与 [两篇听力构造](../../../front/react/scripts/coast-fixtures.py) 只用于测试。未设置实际评分密钥。全量 Go 用另建的本地 socket 集群导出独立 DATABASE_URL 和 DATABASE_URL_TEST，再执行 `make -e test` 及 `go build ./...`。前端用 `npm --prefix front/react test`、`npm --prefix front/admin test`，各自 `run build -- --outDir` 指向 tmp 内专用目录。

| 最终执行 | 结果 |
| --- | --- |
| 原校验器 | 79 个用例、81 个文件或命名引用、7 项设备模板 |
| smoke、browser、reference、repro | 全部成功。smoke 有 205 个前端断言用例，browser 含 PostgreSQL 读回，reference 两套浏览器检查均成功。E01 对 place1、dict01、voice1 缺失引用分别拒绝，不据此判断音轨可播放 |
| 双端构建与测试 | 前端 747，管理端 24，零失败。Vite 保留词典依赖 path 外置与体积提示 |
| Go | 全量 476 个顶层测试通过，另有 7 个原环境跳过。独立 repro 在此之外。6 个依赖缺失的 pilot WAV，1 个仅由 all_note 跨项目隔离接收器启动，详见 checks.txt |
| 新浏览器脚本 | [grid](after/grid/routes.json) 180 条，[paths](after/paths/journeys.json) 30 组，[review](after/review/recheck.json) 41 组，[off](after/off/journeys.json) 1 组。改后 352 张图，同状态改前 21 张。自动组之间有重叠，不合计成场景通过数 |
| 七专项保存核验 | paths 共 53 次 study_attempts，9 条 word_records 含已见，5 条逐句译文，5 份用户学习状态，2 次听力。14 个材料各有暂停恢复图。主账号 27 份材料状态、21 项次日到期。review 另外使用独立账号，不能合并计数 |

**执行中发现并复验**　旧脚本首次运行仍定位旧壳，调整可见导航后又检出首页未及时同步刚写入的草稿、加练原因中缺少分隔。已修复产品逻辑并重跑三条正式命令。界面复核定位到重置链接提示、空队列、语法查阅、原句回跳、缺音推荐和短题恢复等问题，均补了操作断言。无凭据设置首次用了不符合命名规则的测试环境变量，改为项目接受的未设置名称后暴露真实 SQL 错误，修正后复测成功。笔记返回改以实际“返回课文原句”按钮触发。所有已执行的最终自动化检查零失败，未以跳过替代缺口。

## 查证方式

结果 CSV 中的组名对应 after/review/recheck.json、after/paths/journeys.json 或 after/off/journeys.json。原表每一行的截图位于 after/grid/R编号-宽度.png，宽度为 1360、390、320。组内截图、材料键和保存结果见相应阶段目录。操作者只使用隔离的原库种子或明确标注的测试素材。保留首轮资料便于按原操作比较，本轮表与报告优先。
