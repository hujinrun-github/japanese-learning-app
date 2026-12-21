# J听 · 慢听与结算矩阵

按 [通用准备](fixtures.md) 建空号。下面每个格子是一个独立分支，用 G 编号和列名记录，例如 V2-G03 / 跨天 / 无效慢音。除 G06 外，新号无该目标的未来排期，未见、首答时按首次正式题处理；小测单列。提交前先比对题目和原始轨道，不拿选择倍速当播放证据。P 的 End 是相对轨道起点的毫秒数。

| 入口 | 页面操作与答案 | 独立提交的业务 ID 和轨道 |
|---|---|---|
| 整课 | /study?view=course → 开始听力，选西口、下一题选十点 | west、hour 共享 msg 6445，时间段从 4150 开始 |
| 跨天 | /study?view=solo → 跨天听力选東口；模拟到期也可用 J计划 sound → 今日 | day0 → commute，a 6538。其他变体 day1 用 b 4657、改札口の前；day2 用 c 4639、西口 |
| 小测 | /study?view=stats → 开始小测。听后选九点半 · 公交站，再选で，回信按 C09 | hear 用 test 6119，qpart 和 qreply 无听力轨；安静时首题 text 仅为阅读 |
| 自习室 | /study → 蓝伞听力，选书店和明天早上；对照快钟海景咖啡馆、三点半 | place1、time1 共用 all1 11090。快钟 place0、time0 共用 all0 12613 |

| 对照 | 整课 | 跨天 | 小测 | 自习室 |
|---|---|---|---|---|
| G01 原速 | 两项各独立，均 D+3 | 首答独立 D+3 | 两个客观项全对 2/2，无正式 Due | 两项独立 2/2，各 D+3 |
| G02 慢听再原速、仅慢听 | 答前慢放整轨，两项辅助 D+1 | 听 a，辅助 D+1 | hear 辅助，助词独立，1/2 | 慢放整轨两项辅助，正式 0/2 |
| G03 无效播放 | 切速不播切回；另拦 msg.m4a | 拦 a.m4a 后重试 | 拦 test.m4a 后重试 | 拦 media.m4a 后重试 |
| G04 答后帮助 | 两项交齐再从回练听 msg | 给已交 day0 重放 | 已交 hear 后从历史进遮答重做，只听不交 | 已交两项在反馈原地慢听、看稿、刷新 |
| G05 按段 | 先交 west，再慢放 msg 时间段，hour 辅助 | day0 只有一个地点题，仅该题辅助，无时间子分可拆 | hear 是单个组合题，慢听影响这题，qpart 无帮助 | 只交地点后慢放第 4 句，正式 1/2。另测两项同交 |
| G06 提前 | 用 altPlace，沿用 west 原排期 | 用 day1，沿用 commute；单练 extra 另验 | 普通小测无到期绑定，不适用提前结算，仍应保持原正式日期 | 用 voice1，沿用 place1 原排期 |

## 操作与检查

1. **G01、G02**　等播放器显示已听完或已慢听。原速允许完整重播。G02 在改回原速前另端 GET，应看到相应 Aids 中的实际慢听，原速重听后仍保留。独立走初始 3 天，辅助走 1 天，原有 Weak 不靠辅助解除。小测的自评分开计。
2. **G03**　Network 阻断对应 /study/*.m4a，选择 0.8 倍再点播放，看到失败即核对无有效 audio。解除阻断，切回原速完整播放后答对，结果同 G01。另一支只切速不播。负控分别用 Start=End=0 的慢段、Start=5 End=2 的慢段后完整原速，均不应污染。只报原速 Start=1、End=全长、Complete=true 或起头 100 毫秒停止的正确答案应待核验，不得判独立。测试模拟的是服务端证据边界，无法证明外放发声。
3. **G04**　交卷后保存 First、Due、History 数量，再播放 0.8 倍和看稿。刷新或换窗口再取 GET。比较每条已交子题的 Result、Score、Aids、Due 和目标 Stage，不得回写。若普通反馈没有播放器，从遮答重做进入，勿再次交卷。
4. **G05**　蓝伞第 4 句 l13 长 2251，连续音轨绝对起点 102300，相对 all1 是 8839。仅将相对区间写入 Plays。以下分别从空号运行，第一支覆盖同包结算，第二支覆盖整课分题。末尾只看学习 GET，若页面继续操作，先刷新。

```js
await act({Op:'open',ID:'place1'})
await act({Op:'submit',
  Plays:[play('all1',11090),play('all1',11090,0.8,8839,false)],
  Inputs:[answer('place1','书店'),answer('time1','明天早上')]})
console.log((await view()).First)
```

```js
await act({Op:'start',Mode:'module3',Queue:['west','hour']})
await act({Op:'submit',Plays:[play('msg',6445)],Inputs:[answer('west','西口')]})
await act({Op:'next'})
await act({Op:'submit',Plays:[play('msg',6445,0.8,4150,false)],Inputs:[answer('hour','十点')]})
console.log((await view()).Due)
```

5. **G06**　J计划 early 号从单练点换一条改约，用 alt 4488 慢听，选十一点东口。GET 预期 Early=true、Formal=false、Result=辅助，Days 增 D，Due.commuteExtra 仍 D+7。三条具体能力的有弱项前置由 TestV2EarlySlowAcrossTargets 在本地状态构造，既不改系统时钟也不把未绑定的小测当正式到期题。检查 Weak、Stage、Day 和 ID 全部相等。练习日持久化另见 TestPracticeDayAndManualCheckIn。

## 补充轨道

| 题型 | Track 与毫秒 |
|---|---|
| 快钟第 2、3、4 句 | l01 3745，l02 3054，l03 2771 |
| 蓝伞第 2、4 句 | l11 2618，l13 2251 |
| 快钟正文、第 9 句 | article0 51100，r08 3800 |
| 图书馆、面包店 | testL0 6576，testL1 6895 |
| 词音 | east 999，west 844，gate 1226。west 在此列是词音轨，不是整课地点题的 msg |

本轮 Go 的 TestPlayback、TestV2PlaybackBoundaries 覆盖四类入口的原速、慢听和无效证据分支。TestExposureOrder 和 TestClock 覆盖部分片段。浏览器新增 umbrella 走蓝伞真实媒体与失败重试，旧脚本覆盖整课切速、小测慢听及跨天媒体失败看稿。其余矩阵操作作为人工复测步骤，尤其同包示例、跨设备、所有入口的实体出声与跨端回放。
