# 改造前路由与回跳核对

2026-12-19，工作区 japanese-study-v2，ca045ad 加现场未提交版本。以下为源码注册和路径生成点，末列为待确认方案，尚未实施。学员端 A 指 front/react/src/App.tsx，第 42–77 行共 32 条（含条件路由及两个嵌套页），另有通配。下文无前缀的前端源文件相对 front/react/src/pages/。管理端是单独的 BrowserRouter。

## 学员端

| A 行 | 实际 URL | 参数、来源与原行为 | 拟保留位置或改造 |
|---|---|---|---|
|42| /login | returnTo，LoginPage 与 GuestScene，访客试做后去注册 | 统一品牌及体验，保留目标 |
|43| /register | returnTo，RegisterPage，登录与注册互跳均带目标 | 同上 |
|44| /forgot-password | 无，ForgotPasswordPage 返回裸 /login | 携带原目标 |
|45| /reset-password | token，缺失 replace 到找回页，成功回登录 | 保留验证 |
|49| / | home/HomePage.tsx，TodayAction、DailyPlanCard、TodayStudyCard、弱项和复习队列。另有条件推荐和「开始练习」 | 今日本身，一个任务，保留时段和目标，去计划 |
|50| /study | study/StudyPage.tsx，VITE_STUDY_V2 非 off 才注册，详见下表 | 兼容既有链接，去双层壳 |
|51| /search | q、type=words/grammar/all、mode=translate，ContextualSearchDialog 也能进入 | 搜索工具 |
|52| /search/words/:id | q、type、#example-N，WordEntryPage 原样带 search 回检索 | 词条到同词练习 |
|53| /words/review | word/WordReviewPage.tsx，word_id、mode=dictation 或默认 recognition、queue=new/review、level=N5…N1/all、limit、plan_slot、plan_task | 实库八练，保留单词评级及队列 |
|54| /grammar | grammar/GrammarListPage.tsx，q、level、status=all/learning/mastered/unlearned、plan_slot、plan_task。精确匹配可 replace 到详情 | 语法选材 |
|55| /grammar/:id | grammar/grammarDeepLink.ts，quiz=1、#quiz-N、#example-N、#examples，state.fromSearch 或 grammarListSearch，计划标识和上下条 | 详情与换语境，保留子题 |
|56| /speaking | speaking/SpeakingPage.tsx，material_id，返回列表删除该参数。type、level 为请求筛选 | 口语选材及跟读脱稿 |
|57| /listening | listening/listeningFlow.ts，level、status=all/new/practiced/due，推荐、选材和到期 | 听力选材 |
|58| /listening/:id | ListeningTrainingPage.tsx，同上加 sentence，按原阶段、草稿、书签、位置恢复，下一篇沿用筛选，另往课文与跟读 | 同材料盲听、重听和听写 |
|59| /writing | writing/WritingTopicListPage.tsx，选话题、默认队列和独立题 | 写作选材 |
|60| /writing/practice | writing/WritingQueuePage.tsx，topic_id，历史展开在同页，返回 /writing | 同题两稿、评分与历史 |
|61| /writing/questions | WritingQuestionsPage.tsx，独立练习，返回 /writing | 保留独立题 |
|62| /lesson | lesson/lessonCatalog.ts，level、status=completed/incomplete、q、page | 阅读选材 |
|63| /lesson/:id | LessonDetailPage.tsx，#sentence-N（含 0），state.lessonListSearch 返回列表。LessonReading、LessonTranslationPractice，批注开新语法页 | 同文泛读精读，独立已读及逐句译文 |
|64| /lesson/:id/shadowing | shadowing/ShadowingPage.tsx，来自详情、听力、收藏和勘误，回同课 | 保留课文跟读及原评测 |
|65| /notes | note/NoteListPage.tsx，review=due，类型和页码原属请求状态 | 回顾工具 |
|66| /notes/new | NoteEditPage.tsx，成功去新笔记详情 | 保留 |
|67| /notes/:id | NoteDetailPage.tsx，原地编辑、双链、删除与返回列表，source_text 可回 /study?source=… | 保留原句 |
|68| /translation | translation/TranslationListPage.tsx，每日、自由、来源及等级设置 | 翻译选材 |
|69| /translation/practice | TranslationPracticePage.tsx，mode=daily/free、source_id、review=true，sentence_id 优先定位重做，from=favorites 返回收藏，否则重做回错题，普通回翻译 | 同题双向与原评分 |
|70| /translation/practice/grammar | translation/grammarLink.ts，保留上一行五参数并加 q，父练习内查语法，关闭回退或 replace | 保留当前答题与查阅 |
|71| /translation/practice/grammar/:id | 同上，详情也在父级 Outlet | 保留 |
|73| /study-plan | studyplan/StudyPlanPage.tsx，目标、时段、日历和任务链接 | 今日下的计划 |
|74| /settings | settings/SettingsPage.tsx，个人、偏好等 | 个人工具含全站外观 |
|75| /errata | errata/errataSource.ts，module + item_key 定位原题 | 个人工具，修复丢题 |
|76| /favorites | favorites/FavoritesPage.tsx，按服务端 item.path 打开 | 回顾、个人工具，保留来源 |
|77| /mistakes | mistakes/MistakesPage.tsx，按 source_path 打开 | 回顾，保留错题及题次 |
|81| * | 未匹配 replace 到 /，含关闭开关后的 /study | 不用通配替代旧入口 |

学员端保护规则见 front/react/src/router/{ProtectedLayout.tsx,returnTo.ts} 与 api/client.ts。未登录或受保护请求 401 清理后回登录，returnTo 保留 pathname + search + hash，排除外站、认证及 API 路径。React location.state 不随该链接传递。忘记密码和找回链现未传目标。服务 500 不应按 401 处理。

## /study 内部视图

| view | 原解析与行为 | 拟映射 |
|---|---|---|
| 缺省、studio | 无 source 默认读听自习室 | 保留直达材料，入口归单练 |
| today、solo、review、stats | 内有第二套七按钮导航与三主题选择 | 主导航为 /、/study?view=solo、/study?view=review、/study?view=stats，today 兼容 |
| course、words | 海边之约与三个站牌词 | 单练下显式选择示范，不替代真实材料 |
| read、deep | id=0/1 或两位书号句号 00…03、10…13 | 定位原文或精听句 |
| item、retry | id 为 catalog 题目，按 Blind 分派，含练习中队列和结束 | 聚焦题页 |
| source 或无 view 带 source | id 优先于 source，r 加书号句号写书签，dict 前缀转 deep，其他转题 | 原句与原题 |
| summary、pending | 本轮小结、上一轮未结束 | 成果与续练 |

## 菜单外入口和已知差异

- front/react/src/components/layout/navigation.ts 目前桌面首页、搜索及学习、练习、整理分组和账号，手机首页、搜索、单词、语法、课文和更多。study/entry.tsx 与 study/StudyPage.tsx 在旧壳内重复导航。VITE_STUDY_HOME 控制首页推荐，study/entry.tsx 的 pickStudy 可让位给原任务。原链接不能仅改导航。
- front/react/src/components/studyplan/{TodayStudyCard,dailyReading}.tsx 和 studyplan/practiceTask.ts 会组合 slot、task、目标余量上限 200 和阅读筛选。internal/module/plan/model.go 的旧目标落单词、语法、口语、写作、翻译。internal/module/studyplan/translation.go 依赖 /translation 和标题算目标。slots.go 允许 /shadowing，但 A 仅注册 /lesson/:id/shadowing，裸地址会回首页，拟改为可跟读课文选材。studyplan/n2Plan.ts 只把旧 listening 的 JLPT 外链解析为 /listening?level=N2，weekly-test 仍是外部官网。
- internal/data/migrations/postgres/schema/{029_sentence_favorites,033_study_favorites}.sql 生成词条、语法、课文、听力、两种原句、口语、跟读、写作、翻译、笔记及样课链接。internal/module/study/store.go 另写原句笔记及错题。lesson/lessonAnnotations.ts、组件 StudySupplement、search/SearchResults.tsx、上下文词典也生成详情跳转。
- mistakes/mistakeInput.ts 的单词 source_path 只有 /words/review，语法仅到知识点，具体题号在 item_key。home/weakness.ts 另还原词号和模式。internal/data/postgres/translation_store.go 保存 sentence_id。errata/errataSource.ts 原有口语、翻译未拼入 ID。回练需按类型和原键补齐，不能误换下一题。
- 回跳有三种现状，URL、router state 和组件内部状态。原列表筛选、查阅前答题、写作历史、跟读和逐句断点需要分别验刷新、登录回跳与再入。

## 管理端

来源 front/admin/src/{main.tsx,App.tsx,components/Layout/Layout.tsx,pages/Login/Login.tsx,api/client.ts}。独立入口共 12 条，无通配。AuthGuard 未持 admin_token 时 replace /login，state.from 记录 location；原登录成功固定去 /words，未消费 from，退出清除会话并回 /login。各页筛选走 API 请求，未注册客户端查询参数。保留管理员权限与十项原导航。

| URL | 页面及入口 |
|---|---|
| /login | Login |
| / | 保护布局 index replace /words |
| /words | Words |
| /grammar | Grammar |
| /speaking | Speaking |
| /writing | Writing |
| /translation | Translation |
| /practice-links | PracticeLinks，另有 /translation 内链 |
| /shadowing-materials | ShadowingMaterials |
| /users | Users |
| /records | Records |
| /errata | Errata |

## 改前取证

[截图目录](before/) 中 35173-login 来自原共享前端未登录页。today、studio、word、lesson、plan、settings、practice 来自同一代码的隔离 PostgreSQL、Go 和 Vite 临时副本，分别在 1280 和 390 宽 Chrome 视口采集。空库状态不代表共享库数据。原有 screens 与同事的测试目录未改。
