import {useInterfaceText} from '@/i18n/interfaceText'
import {LibraryReview} from './Practice'
import {workLabel} from './library'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import {
  groups,
  modules,
  routes,
  forms,
  when,
  date,
  summarize,
  type Study,
  type Prefs,
  type Attempt,
} from './model'
import type { Props } from './Studio'
import { Feedback } from './Exercise'

export function title(s: Study, id: string) {
  const q = s.Items[id]
  if (!q) return s.Practice?.[id]?workLabel(s.Practice[id]):''
  return q.Word ? q.Word + ' · ' + forms[q.F] : q.Title
}
export function Today({ s, send, open, go }: Props) {
  const ui = useInterfaceText()

  const { Prefs: p, Plan: plan } = s,
    list = plan.List || []
  const next = s.Current || list[0]
  const set = (prefs: Partial<Prefs>) => send({ Op: 'prefs', Prefs: { ...p, ...prefs } })
  const reason = s.Current
    ? '上次停在这里，继续未完成的题'
    : plan.Return
      ? '欢迎回来，先从熟悉的内容开始'
      : plan.First
        ? '初次练习 · 三分钟内可以完成'
        : next === 'intro'
          ? '今天学一句新表达'
          : '先复核到期的能力，再练新内容'
  return (
    <>
      <div className="columns">
        <div>
          <section>
            <img className="art" src={'/study/' + ['coast', 'ink', 'night'][p.Theme] + '.svg'} alt="" />
            <small>
              {s.Day}　{ui('今日 ·')} {p.Minutes} {ui('分钟')}
            </small>
            <h1>{p.Rest ? ui('今天休息') : next ? title(s, next) : ui('今天可以收工了')}</h1>
            {!p.Rest && (
              <p>
                {next
                  ? reason + ' · 约 ' + s.Items[next].Cost + ' 分钟'
                  : ui('暂无合适的新题。可以自选一篇，或回看原句。')}
              </p>
            )}
            <div className="row">
              {p.Rest ? (
                <button onClick={() => set({ Rest: false })}>{ui('取消休息')}</button>
              ) : s.Current ? (
                <button className="main" onClick={() => open(s.Current)}>
                  {ui('继续练习')}
                </button>
              ) : list.length ? (
                <button
                  className="main"
                  onClick={async () => {
                    const v = await send({ Op: 'start', Mode: 'today', Queue: list })
                    if (v) go('item', v.Current)
                  }}
                >
                  {ui('开始学习')}
                </button>
              ) : (
                <button onClick={() => go('studio')}>{ui('自选材料')}</button>
              )}
              <button onClick={() => go('course')}>{ui('海边之约')}</button>
              <button onClick={() => go('summary')}>{ui('收工')}</button>
            </div>
          </section>
          <section>
            <h2>{ui('今天的清单')}</h2>
            {(s.Current ? [s.Current, ...(s.Queue || [])] : list).map((id) => (
              <p className="line" key={id}>
                {title(s, id)} <span>{s.Items[id].Cost} {ui('分钟')}</span>
              </p>
            ))}
            {Object.entries(plan.Held).map(([target, why]) => (
              <p key={target}>
                {title(s, s.Due[target].ID)} · {why}
              </p>
            ))}
            <Link to="/study-plan">{ui('原计划与时段清单')}</Link>
          </section>
        </div>
        <div>
          <section>
            <h2>{ui('今天有多久？')}</h2>
            <div className="row">
              {[3, 8, 15].map((n) => (
                <button key={n} aria-pressed={p.Minutes === n} onClick={() => set({ Minutes: n })}>
                  {n} {ui('分钟')}
                </button>
              ))}
            </div>
            <p>{ui('只调整今天。常用')} {p.Usual} {ui('分钟。')}</p>
            <div className="row">
              <button aria-pressed={p.Quiet} onClick={() => set({ Quiet: !p.Quiet })}>
                {p.Quiet ? ui('恢复声音') : ui('安静模式')}
              </button>
              <button onClick={() => set({ Rest: !p.Rest })}>
                {p.Rest ? ui('取消今日休息') : ui('休息一天')}
              </button>
            </div>
            {p.Quiet && <p>{ui('听说暂缓，今天可以只做文字练习。')}</p>}
          </section>
          <section>
            <h2>{ui('我的计划')}</h2>
            {(['Goal', 'Usual', 'Prefer'] as const).map((key, i) => (
              <div key={key}>
                <p>{['每周目标 · 天', '常用时长 · 分钟', '同级任务偏好'][i]}</p>
                <div className="row">
                  {[
                    [2, 4, 6],
                    [3, 8, 15],
                    ['均衡', '听说', '读写'],
                  ][i].map((value) => (
                    <button
                      key={value}
                      aria-pressed={(p[key] || '均衡') === value}
                      onClick={() => set({ [key]: value })}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  )
}
export function Course({ s, go, open, send, solo }: Props & { solo: boolean }) {
  const ui = useInterfaceText()

  const p = s.Prefs,
    route = p.Route,
    quiet = (!solo && route === 2) || p.Quiet
  const chosen = solo ? routes[0] : routes[route]
  const unfinished = chosen.find(
    (i) =>
      !s.Finished['module' + i] &&
      !(quiet && i === 1 && s.Finished.module1quiet) &&
      !(quiet && (i === 3 || i === 4)),
  )
  const start = async (i: number) => {
    const queue = groups(quiet)[i]
    if (s.Run && (s.Paused || s.Mode === 'module' + i)) {
      go('pending', String(i))
      return
    }
    const v = await send({
      Op: 'start',
      Mode: 'module' + i + (quiet && i === 1 ? 'quiet' : ''),
      Queue: queue,
    })
    if (v) go('item', v.Current)
  }
  return (
    <>
      <h1>{solo ? ui('专项单练') : ui('海边之约')}</h1>
      {solo ? (
        <div className="row">
          <button onClick={() => go('words')}>{ui('单词 · 八种练法')}</button>
          <button onClick={() => go('studio')}>{ui('读听自习室')}</button>
          <button onClick={() => open('relay')}>{ui('跨天转述')}</button>
          <button onClick={() => open('day0')}>{ui('跨天听力')}</button>
          <button onClick={() => open('extra')}>{ui('换一条改约')}</button>
          <button onClick={async()=>{
            if(!s.Run&&s.Plan.List?.length===1&&s.Plan.List[0]==='intro'){
              const v=await send({Op:'start',Mode:'today',Queue:['intro']})
              if(v?.Current)go('item',v.Current)
            }else open('intro')
          }}>{ui('新授 · 遅れる')}</button>
        </div>
      ) : (
        <>
          <img src="/study/coast.svg" className="art" alt={ui('沿海电车')} />
          <div className="row">
            {['完整一课', '只练沟通', '安静练习'].map((name, i) => (
              <button
                key={i}
                aria-pressed={route === i}
                onClick={() => send({ Op: 'prefs', Prefs: { ...p, Route: i } })}
              >
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      {!solo && (
        <div className="row">
          {unfinished !== undefined ? (
            <button className="main" onClick={() => start(unfinished)}>
              {ui('继续本课 ·')} {modules[unfinished]}
            </button>
          ) : (
            <strong>{ui('当前路线已完成')}</strong>
          )}
        </div>
      )}
      <section>
        {chosen.map((i) => {
          const done = s.Finished['module' + i] || (quiet && i === 1 && s.Finished.module1quiet)
          return (
            <div key={i} className="line">
              <div>
                <small>
                  0{i + 1} · {modules[i]}
                </small>
                <h3>
                  {
                    [
                      '读懂一条邀约',
                      '看懂车站指示牌',
                      '在哪里见面',
                      '听懂临时改约',
                      '脱稿回复朋友',
                      '转告同行的人',
                      '回一条确认消息',
                    ][i]
                  }
                </h3>
              </div>
              <button disabled={!solo && p.Quiet && (i === 3 || i === 4)} onClick={() => start(i)}>
                {done
                  ? ui('已完成 · 再练')
                  : !solo && p.Quiet && (i === 3 || i === 4)
                    ? ui('暂缓')
                    : '开始' + modules[i]}
              </button>
            </div>
          )
        })}
      </section>
      {solo && (
        <section>
          <h2>{ui('也可以只做一题')}</h2>
          <div className="row">
            {['invite', 'observe', 'action', 'exist', 'west', 'speak', 'tell', 'build', 'reply'].map(
              (id) => (
                <button
                  key={id}
                  onClick={() =>
                    open(id === 'west' && s.Seen.west === 'context' && !s.Seen.day0 ? 'altPlace' : id)
                  }
                >
                  {s.Items[id].Title}
                </button>
              ),
            )}
          </div>
        </section>
      )}
    </>
  )
}
export function Review(props: Props) {
  const ui = useInterfaceText()

  const { s, open, go } = props
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const entries = Object.entries(s.Due).sort(
    (a, b) => Number(!!b[1].Weak) - Number(!!a[1].Weak) || a[1].Day.localeCompare(b[1].Day),
  )
  const library=Object.values(s.Practice||{})
  const due=library.filter(w=>w.Due && w.Due<=s.Day)
  const weak=library.filter(w=>w.First.Formal&&!w.First.Correct)
  const wrong = Object.values(s.First).filter((a) => a.Result === '错误' && !a.Reveal)
  return (
    <>
      <h1>{ui('回顾')}</h1>
      <div className="row">
        <input
          aria-label={ui('筛选回顾')}
          placeholder={ui('按能力、材料查找')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button onClick={() => go('stats')}>{ui('学习成果')}</button>
        <Link to="/mistakes">{ui('错题')} {wrong.length+weak.length}</Link>
        <Link to="/notes">{ui('笔记')}</Link>
      </div>
      <p>
        {ui('到期')} {entries.filter(([, d]) => d.Day <= s.Day).length+due.length} {ui('项 · 优先复核')}{' '}
        {entries.filter(([, d]) => d.Weak).length+weak.filter(w=>!w.Last.Correct).length} {ui('项')}
      </p>
      <LibraryReview s={s} filter={filter}/>
      {!entries.length && !Object.keys(s.Practice||{}).length && <p>{ui('暂无待练。可以从单练选择材料。')}</p>}
      {entries.map(([target, d]) => {
        const id = d.Weak || d.ID,
          q = s.Items[id],
          next = s.Plan.Next[target],
          a = s.First[id]
        if (
          !q ||
          !a ||
          !(title(s, id) + q.Q + (q.Blind || q.Reading ? s.Materials[q.NBook].Title : '')).includes(
            filter,
          )
        )
          return null
        return (
          <section key={target}>
            <small>
              {d.Weak ? ui('优先复核') : ui('普通复习')} · {when(d.Day, s.Day)}{' '}
              {d.ResolvedBy ? ui('· 已通过换题验证') : ''}
            </small>
            <h2>{title(s, id)}</h2>
            <p>
              {when(a.Day, s.Day)} ·{' '}
              {q.Blind && d.Weak ? '漏听了' + (q.Pos === 1 ? '改约地点' : '时间') : a.Result}{' '}
              {a.Aids?.join(' · ')} {!a.Correct && s.Last[id].Correct && ' · 首次答错，已纠正'}
            </p>
            <div className="row">
              {next ? (
                <button className="main" onClick={() => open(next)}>
                  {d.Day > s.Day ? ui('提前加练 ·')+' ' : ''}
                  {next === 'confirm'
                    ? ui('新留言 · 只考地点')
                    : next === 'voice1'
                      ? ui('红提包 · 仅地点')
                      : title(s, next)}
                </button>
              ) : (
                <span>{ui('待新题')}</span>
              )}
              {q.Blind && (
                <button onClick={() => go('deep', '' + q.NBook + q.Pos)}>{ui('回听第')} {q.Pos + 1} {ui('句')}</button>
              )}
              <button onClick={() => setSelected(selected === id ? '' : id)}>{ui('首答详情')}</button>
              <button onClick={() => go('retry', id)}>{ui('原题回练')}</button>
            </div>
            {selected === id && <Feedback s={s} id={id} />}
          </section>
        )
      })}
      <h2>{ui('收藏与个人提示')}</h2>
      <Link to="/favorites">{ui('打开收藏')}</Link>
      {Object.keys(s.Notes).map((id) => (
        <button key={id} onClick={() => go('source', id)}>
          {s.Notes[id] || id}
        </button>
      ))}
      <h2>{ui('作答历史')}</h2>
      <div className="row">
        {Object.keys(s.First)
          .reverse()
          .map((id) => (
            <button key={id} onClick={() => open(id)}>
              {title(s, id)} · {s.First[id].Result}
            </button>
          ))}
      </div>
    </>
  )
}
export function Outcomes({ s, go, send, open, summary }: Props & { summary: boolean }) {
  const ui = useInterfaceText()

  const [days, setDays] = useState(7)
  const history = s.History || [],
    start = date(s.Day, 1 - days)
  const rows = history.filter((a) => a.Day >= start)
  const stats = summarize(
    summary ? history.filter((a) => a.Run === (s.LastRun || s.Run) && !!a.Run) : rows,
  )
  const daysSet = new Set([...history.map((a) => a.Day), ...(s.Days || [])])
  const count = (after: string) => [...daysSet].filter((d) => d >= after && d <= s.Day).length
  const week = date(s.Day, -((new Date(s.Day).getUTCDay() + 6) % 7))
  const quiz = rows.filter((a) => a.Quiz && a.New && !a.Self)
  const fraction = (a: Attempt[]) => {
    const r = summarize(a)
    return r.independent + ' / ' + r.total
  }
  async function test() {
    if (s.Run) {
      go('pending', 'quiz')
      return
    }
    const v = await send({
      Op: 'start',
      Mode: 'quiz',
      Queue: [s.Prefs.Quiet ? 'text' : 'hear', 'qpart', 'qreply'],
    })
    if (v) go('item', v.Current)
  }
  return (
    <>
      <h1>{summary ? ui('本轮小结') : ui('学习成果')}</h1>
      <section>
        <h2>
          {ui('本周')} {count(week)} / {s.Prefs.Goal} {ui('天')}
        </h2>
        <p>
          {ui('近 7 天练习')} {count(date(s.Day, -6))} {ui('天 · 近 30 天练习')} {count(date(s.Day, -29))} {ui('天')}
        </p>
        {!summary && (
          <div className="row">
            {[7, 30].map((n) => (
              <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
                {n} {ui('天')}
              </button>
            ))}
          </div>
        )}
        <p>{ui('正式客观题 · 独立答对')}</p>
        <h1>{stats.total ? stats.independent + ' / ' + stats.total : ui('暂无数据')}</h1>
        <p>
          {ui('待核验')} {rows.filter((a) => a.Result === '待核验').length} {ui('· 自评')} {stats.self} {ui('· 重做')}{' '}
          {stats.retries} {ui('· 提前加练')} {stats.early}
        </p>
        {days === 30 && (
          <p>
            {ui('头 7 天')} {fraction(rows.filter((a) => a.Day <= date(start, 6)))} {ui('· 近 7 天')}{' '}
            {fraction(rows.filter((a) => a.Day >= date(s.Day, -6)))}
          </p>
        )}
      </section>
      <section>
        <h2>{ui('阶段小测 ·')} {s.Prefs.Quiet ? ui('阅读') : ui('听力')}</h2>
        <p>
          {ui('独立答对')}{' '}
          {quiz.length
            ? quiz.filter((a) => a.Result === '独立').length + ' / ' + quiz.length
            : ui('暂无数据')}{' '}
          {ui('· 回信自评')} {rows.filter((a) => a.ID === 'qreply').length} {ui('次')}
        </p>
        <button className="main" onClick={test}>
          {ui('开始小测')}
        </button>
      </section>
      <section>
        <h2>{ui('下次练习')}</h2>
        {Object.entries(s.Plan.Held).map(([target, reason]) => (
          <p key={target}>
            {title(s, s.Due[target].ID)} · {reason}
          </p>
        ))}
        {Object.values(s.Due)
          .sort((a, b) => a.Day.localeCompare(b.Day))
          .map((d) => (
            <p key={d.ID}>
              {when(d.Day, s.Day)} · {title(s, d.ID)} · {d.Reason}
            </p>
          ))}
        <div className="row">
          <button onClick={() => go('review')}>{ui('回顾原句')}</button>
          <button onClick={() => go('course')}>{ui('回到课程')}</button>
          {s.Current && <button onClick={() => open(s.Current)}>{ui('继续上次练习')}</button>}
        </div>
      </section>
      <LibraryReview s={s}/><h2>{ui('近期记录')}</h2>
      {rows.slice(0, 40).map((a, i) => (
        <div className="line" key={i}>
          {s.Practice?.[a.ID]?<Link to={s.Practice[a.ID].Path}>{a.Day} · {title(s,a.ID)}</Link>:<button onClick={() => open(a.ID)}>
            {a.Day} · {title(s, a.ID)}
          </button>}
          {a.Result} {a.Method} {a.Early ? ui('加练') : ''}
        </div>
      ))}
    </>
  )
}
