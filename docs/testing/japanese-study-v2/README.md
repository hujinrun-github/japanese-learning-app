# 日语学习 V2 测试入口

[可筛选用例总表](cases.csv) · [数据与接口操作](fixtures.md) · [慢听四入口矩阵](listening.md) · [真机操作](devices.md) · [设备记录空表](device-records.csv) · [本次运行报告](report.md)

## 先跑一轮

在包含当前 V2 代码的仓库根目录执行。ZIP 按相对路径解到同一版本的工作区即可。测试包不附带业务实现、旧脚本或数据库。需要 Go ≥ 1.24、Node、npm、已安装的根目录及 front/react 依赖、学习端词典文件、Chrome、含 pg_trgm 的 PostgreSQL 工具。使用普通用户，勿用 root 启动 initdb。现有工作区可按下列命令使用本地工具，无需写配置或安装依赖。

```bash
export PATH="$PWD/tmp/npm/bin:$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
if [ -x "$PWD/tmp/node_modules/@embedded-postgres/darwin-arm64/native/bin/initdb" ]; then
  export PG_BIN="$PWD/tmp/node_modules/@embedded-postgres/darwin-arm64/native/bin"
fi
R=docs/testing/japanese-study-v2/run.sh
bash "$R" smoke
```

其他机器使用 PATH 中已有的 Node、npm 和 initdb，或将 PG_BIN 指向包含 initdb、postgres、pg_ctl 的目录。全新副本缺前端依赖时，先在该副本按锁文件执行 `npm ci && npm --prefix front/react ci && npm --prefix front/react run prepare:dict`。不要对正在提供预览的依赖目录执行 ci。

**最短人工路径**　运行 `bash "$R" manual`，从输出的回环地址注册空号。读听自习室 → 听力 · 由衣找到了吗？ → 播放整条留言，等已听完 → 书店 → 只交地点 → 逐句精听 → 第 4 句 → 原速 · 切至 0.8 倍 → 播放，等已慢听 → 返回盲听 → 明天早上 → 核对答案 → 刷新 → 成果。期望地点独立、时间辅助、正式 1 / 2。初始计划日 2026-12-19，回顾日期分别为 22 日和 20 日。按 [J0](fixtures.md) 查完整 GET。只切换倍速、未真正慢放时，另取新号原速听完再答，两项均应独立。

## 拆开执行

每条命令从空环境开始。可分别在仓库根目录复制，环境工具路径同上。

| 命令 | 运行内容 | 应查看的输出 |
|---|---|---|
| `bash docs/testing/japanese-study-v2/run.sh ui` | 学习端 TypeScript 无输出检查与 Vitest 定向回归 | ui.log 中组件测试名与总数 |
| `bash docs/testing/japanese-study-v2/run.sh api` | make test-db，学习模块全包及迁移、旧词评级、打卡、翻译、回退选定测试 | api.log 中 TestV2 开头的新用例与相关旧用例 |
| `bash docs/testing/japanese-study-v2/run.sh browser` | TestV2Journeys，真实注册、React、服务端、PostgreSQL | browser.log 中四组旅程和五条 SQL 断言 |
| `bash docs/testing/japanese-study-v2/run.sh reference` | 原 TestStudyBrowser、TestStudyBrowserHome，旧脚本与截图均在临时副本运行 | reference.log 与 screens/ |
| `bash docs/testing/japanese-study-v2/run.sh repro` | 单独验证 E01 不可播放的音轨引用 | repro.log，当前应观察到失败，修复后须三支均绿 |
| `CASE_HOME=off bash docs/testing/japanese-study-v2/run.sh manual` | 保留 V2 服务与旧详情入口，关掉新版首页推荐 | 打印临时地址，真实手工操作，启动成功不代表用例通过 |
| `python3 docs/testing/japanese-study-v2/check.py` | 用 Python 3.10 以上校验编号、CSV、设备表、实现和测试引用 | 可追加设计 v2 目录作参数核对两张原表 |

smoke 按 ui、api、browser 顺序运行，任一失败即非零退出。reference 和 repro 单列。脚本以仓库 Makefile 的 test-db 初始化专用测试库，按包显式执行 go test -count=1。未直接执行会读取默认环境的全库 make test，也不要在原目录直接运行会写历史截图的 make test-study-browser。

## 隔离与清理

- 脚本先打印独立的 `Output` 临时目录，在其中复制所需代码和现有依赖。不复制 .env.local、预览的库、旧报告及账号。各轮单独 initdb，仅使用私有 Unix 套接字，应用库 postgres 和测试库 study_cases_test 分开。REQUIRE_TEST_DATABASE=1，测试通过 internal/testdb 创建并清理随机 schema。缺少配置、pg_trgm 或连接失败均当轮失败。
- 新浏览器服务和 Vite 只绑定 127.0.0.1 的系统分配端口，WebSocket 同端口。旧脚本原样运行，设置 127.0.0.1 与 port=0，Vite 5 可能回落到本机开发端口，复跑前避开正占用开发端口的预览。测试只向本轮服务注册 example.test 账号。JWT 和密码临时生成，不收集真人账号。固定时钟、预置和日切都只在测试二进制内，禁止拿这些请求操作其他实例。
- **K隔离**　每条分支使用独立号与浏览器上下文。关闭上下文，manual 可 Ctrl+C 或等待自动退出（默认 3600 秒，可设 CASE_SECONDS=1 至 3600）。脚本退出仅停止自己创建的集群并回收临时数据和源码副本，保留该轮日志与参考截图。确认目录来自本次 Output 且服务已停后按需移除该目录。不要清共享 schema 或关闭其他端口。
- **K故障**　在 K隔离 前先解除断网、请求拦截、离线及限速，关闭第二上下文。**K设备** 另按设备清单停止采集、删除回放、撤销站点权限，清除该测试来源的站点存储。
- 若遇启动失败，查本轮 init.log、pg.log 及命令退出码。同一用例换全新一轮复跑，保留两次结果。不要用已见过素材的账号重复测独立首答。

## 如何读表和记录

设计基于 japanese-study/v2 的 acceptance.csv、coverage.csv、design.pdf、requirements.md 和 guide.md。当前仓库的 docs/study-v2 只作实现定位与历史参考。PDF 第 12 页是建议接口，实测统一使用 GET/POST /api/v1/study 及旧模块真实接口。原型的重置、模拟到明天不作为生产功能。

- 每行一项设计及一组有状态场景。V2-A01 至 V2-G06 是稳定 ID。P0 优先验证首答、隐私、进度及关键通路；P1 覆盖交互与材料细节。可按编号、前端/后端状态、验证方式、优先级筛选。多分支可追加“用例 ID / 分支 / 设备”记录。
- 位置相对仓库根，`路径#测试名` 指向 Go 函数、Vitest 标题或浏览器函数，多个引用用竖线分隔。原浏览器脚本无分组函数名，按相邻 Go 入口和原脚本中的操作定位。带 journeys 的文件及 switches.test.tsx 为新增，catalog_repro_test.go 为独立失败复现，其他为引用。
- “关联自动化通过”仅表示相应断言本轮已执行通过。部分用例的 UI 与 API 由不同样本分别验证。必须同时看最后一列和运行报告，不能按行汇总为验收通过数。未实际执行的步骤、真实设备、无素材的分支均待测。严格复测须核对当前行全部断言、反例和不变量。
- 每次另存记录，字段建议为用例 ID、分支、代码版本、时间及计划时区、设备/账号代号、操作顺序、响应状态和关键字段、操作前后条数、预期、实测、结论、证据路径、问题号、清理结果。证据脱敏，去掉令牌、邮箱、录音、密码和本机路径。
