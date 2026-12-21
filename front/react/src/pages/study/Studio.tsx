import {useInterfaceText} from '@/i18n/interfaceText'
import {Link} from 'react-router-dom'
import { useEffect, useState, useRef } from 'react'
import { DictionaryButton } from '@/pages/search/ContextualSearch'
import { FavoriteButton } from '../favorites/FavoriteButton'
import { Player } from './Media'
import { type Study, type Send, when, type Mark, type Input } from './model'
export type Props = {
  s: Study
  send: Send
  go: (page: string, id?: string) => void
  open: (id: string) => void
}
export function Excerpt({ s, send, id }: { s: Study; send: Send; id: string }) {
  const ui = useInterfaceText()

  const [note, setNote] = useState(s.Notes[id] || '')
  return (
    <div className="row">
      <input
        aria-label={ui('个人提示')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={ui('写下个人提示')}
        maxLength={600}
      />
      <button disabled={!note.trim()} onClick={() => send({ Op: 'note', ID: id, Text: note })}>
        {s.Notes[id] === note ? ui('已存笔记') : ui('存笔记')}
      </button>
      <FavoriteButton target={{ kind: 'reading_sentence', key: 'study-' + id }} showRemove />
    </div>
  )
}
function Line({ text, ruby }: { text: string; ruby?: boolean }) {
  return (
    <span lang="ja">
      {text.split(/(\[[^\]]+\])/).map((v, i) => {
        const [a, b] = v.slice(1, -1).split('/')
        return v.startsWith('[') ? (
          ruby ? (
            <ruby key={i}>
              {a}
              <rt>{b}</rt>
            </ruby>
          ) : (
            a
          )
        ) : (
          v
        )
      })}
    </span>
  )
}
export function Studio({ s, go, open }: Props) {
  const ui = useInterfaceText()

  const [query, setQuery] = useState(sessionStorage.getItem('study-filter') || '')
  const [unread, setUnread] = useState(false)
  return (
    <>
      <h1>{ui('读听自习室')}</h1><div className="row"><Link to="/lesson">{ui('课文库')}</Link><Link to="/listening">{ui('听力库')}</Link></div><h2>{ui('海岸示范材料')}</h2>
      <div className="row">
        <input
          placeholder={ui('搜索标题、难度、体裁')}
          aria-label={ui('搜索材料')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            sessionStorage.setItem('study-filter', e.target.value)
          }}
        />
        <button aria-pressed={unread} onClick={() => setUnread(!unread)}>
          {ui('只看未读')}
        </button>
      </div>
      <div className="columns">
        {s.Materials.map((b, n) => {
          const mark = s.Books[n]
          if (!(b.Title + b.Ch + b.Level + b.Type).includes(query) || (unread && mark.Read)) return null
          return (
            <section key={b.Title}>
              <img className="art" src={'/study/' + b.Art + '.svg'} alt="" />
              <small>
                {b.Level} · {b.Type} · {b.Mins} {ui('分钟')}
              </small>
              <h2 lang="ja">{b.Title}</h2>
              <p>{b.Aim}</p>
              <div className="row">
                <button className="main" onClick={() => go('read', String(n))}>
                  {mark.Read ? ui('回读') : mark.Sentence ? ui('继续阅读') : ui('开始阅读')}
                </button>
                <button onClick={() => open('place' + n)}>{ui('听力 ·')} {b.TitleL}</button>
              </div>
              <p>
                {mark.Read ? ui('已读') : ui('未读')} {ui('· 大意')}{s.First['gist' + n] ? ui('已答') : ui('未答')} {ui('· 依据')}
                {s.First['proof' + n] ? ui('已答') : ui('未答')} {ui('· 书签第')} {mark.Sentence + 1} {ui('句')}
              </p>
              <Followup s={s} n={n} open={open} />
            </section>
          )
        })}
      </div>
      <p>{ui('不想换难度？可以回读原文，或结束本轮。泛读与原课文翻译进度分开保存。')}</p>
    </>
  )
}
export function Followup({ s, n, open }: { s: Study; n: number; open: Props['open'] }) {
  const ui = useInterfaceText()

  return (
    <>
      {['place', 'time', 'gist', 'proof'].map((prefix) => {
        const key = prefix + n,
          d = s.Due[key]
        if (!d) return null
        const next = s.Plan.Next[key]
        return (
          <div key={key} className="line">
            <span>
              {d.Weak
                ? when(s.First[d.Weak].Day, s.Day) +
                  (prefix === 'place' ? '漏听了地点' : prefix === 'time' ? '漏听了时间' : '需要再读')
                : ui('普通复习')}{' '}
              · {when(d.Day, s.Day)}
            </span>
            {next ? (
              <button onClick={() => open(next)}>
                {next === 'confirm'
                  ? ui('新留言 · 只考地点')
                  : next === 'voice1'
                    ? ui('红提包 · 仅地点')
                    : s.Items[next].Title}
              </button>
            ) : (
              <span>{ui('待新题')}</span>
            )}
            <button onClick={() => open(key)}>{ui('回原题')}</button>
          </div>
        )
      })}
    </>
  )
}
export function Reading(props: Props & { n: number }) {
  const ui = useInterfaceText()

  const { s, send, n, go, open } = props,
    b = s.Materials[n]
  const [mark, setMark] = useState(s.Books[n]),
    [inspect, setInspect] = useState(false)
  useEffect(() => {
    if (s.Seen['reading' + n] === 'started' && !s.First['proof' + n] && !s.Aids['proof' + n])
      void send({ Op: 'help', Book: n, Text: '回看正文' })
  }, [])
  const start = useRef(Date.now()),
    current = useRef(mark)
  function save(patch: Partial<Mark>) {
    const next = {
      ...current.current,
      ...patch,
      Seconds: current.current.Seconds + Math.floor((Date.now() - start.current) / 1000),
    }
    start.current = Date.now()
    current.current = next
    setMark(next)
    void send({ Op: 'bookmark', Book: n, Mark: next })
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) save({})
    }, 15000)
    function visibility() {
      start.current = Date.now()
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  const i = mark.Sentence,
    line = b.R[i]
  function focus(j: number) {
    save({ Sentence: j })
    setInspect(true)
    void send({ Op: 'help', Text: '精读', Book: n })
  }
  return (
    <>
      <div className="row">
        <button onClick={() => go('studio')}>{ui('换篇')}</button>
        <button onClick={() => save({ Ruby: !mark.Ruby })} aria-pressed={mark.Ruby}>
          {ui('注音')}
        </button>
        <button onClick={() => save({ Large: !mark.Large })} aria-pressed={mark.Large}>
          {ui('大字')}
        </button>
        <button onClick={() => open('place' + n)}>{ui('听留言')}</button>
      </div>
      <h1>{b.Title}</h1>
      <p>
        {b.Aim} {ui('· 泛读')} {mark.Seconds} {ui('秒')}
      </p>
      {!s.Prefs.Quiet && <Player s={s} send={send} track={'article' + n} label={ui('全文朗读')} />}
      <section className={mark.Large ? 'article large' : 'article'}>
        {b.Groups.map((first, g) => (
          <div key={g} className="paragraph">
            <button onClick={() => save({ Sentence: first })} aria-label={'书签第 ' + (g + 1) + ' 段'}>
              {g + 1}
            </button>
            <div>
              {b.R.slice(first, b.Groups[g + 1]).map(([text], k) => (
                <button
                  key={k}
                  className="sentence"
                  aria-pressed={first + k === i}
                  onClick={() => focus(first + k)}
                >
                  <Line text={text} ruby={mark.Ruby} />
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
      {inspect && line.length > 1 && (
        <section>
          <small>{ui('第')} {i + 1} {ui('句 · 已记录精读帮助')}</small>
          <h2>
            <Line text={line[0]} ruby />
          </h2>
          <DictionaryButton text={line[0].replace(/\[([^/]+)\/[^\]]+\]/g, '$1')} />
          <Player track={'r' + n + i} s={s} send={send} />
          <p>{line[1]}</p>
          <p>{line[2]}</p>
          <p>{line[3]}</p>
          {line.slice(4).map((w) => (
            <p key={w}>{w.split('|').join(' · ')}</p>
          ))}
          <div className="row">
            <button disabled={!i} onClick={() => focus(i - 1)}>
              {ui('上句')}
            </button>
            <button disabled={i + 1 === b.R.length} onClick={() => focus(i + 1)}>
              {ui('下句')}
            </button>
          </div>
          <Excerpt key={i} s={s} send={send} id={'r' + n + i} />
        </section>
      )}
      <div className="row">
        <button onClick={() => save({ Read: true })}>{mark.Read ? ui('已读') : ui('记为已读')}</button>
        <button className="main" onClick={() => open('gist' + n)}>
          {ui('收起全文，答大意')}
        </button>
        <button onClick={() => open('story' + n)}>{ui('换篇验证')}</button>
      </div>
      <Followup s={s} n={n} open={open} />
    </>
  )
}
export function Deep({ s, send, go, open, n, i }: Props & { n: number; i: number }) {
  const ui = useInterfaceText()

  const b = s.Materials[n],
    id = 'dict' + n + i,
    line = b.L[i]
  const [show, setShow] = useState(false)
  return (
    <>
      <h1>{ui('精听 · 第')} {i + 1} {ui('句')}</h1>
      <p>
        {b.Title} · {b.TitleL}
      </p>
      <div className="row">
        {b.L.map((_, j) => (
          <button key={j} aria-pressed={i === j} onClick={() => go('deep', '' + n + j)}>
            {ui('第')} {j + 1} {ui('句')}
          </button>
        ))}
      </div>
      <section>
        <Player s={s} send={send} track={'l' + n + i} loop />
        <div className="row">
          <button
            onClick={() => {
              if (!show) void send({ Op: 'help', ID: id, Text: '关键词' })
              setShow(!show)
            }}
          >
            {show ? ui('遮住原句') : ui('看关键词与原文')}
          </button>
          <button onClick={() => open(id)}>{ui('整句听写')}</button>
          <button onClick={() => open('shadow' + n + i)}>{ui('跟读对照')}</button>
        </div>
        {show && line && (
          <>
            <h2>
              <Line text={line[0]} ruby />
            </h2>
            <p>{line[1]}</p>
            <p>{line[2]}</p>
            <p>{line[3].split('|').join(' · ')}</p>
          </>
        )}
        <Excerpt s={s} send={send} id={id} />
      </section>
      <div className="row">
        <button className="main" onClick={() => go('retry', (i === 3 ? 'time' : 'place') + n)}>
          {ui('遮答改选')}
        </button>
        <button onClick={() => open('place' + n)}>{ui('返回盲听')}</button>
        <button onClick={() => go('review')}>{ui('回顾')}</button>
      </div>
    </>
  )
}
export function Blind(props: Props & { id: string; retry: boolean }) {
  const ui = useInterfaceText()

  const { id, s, send, go, open, retry } = props,
    n = Number(id.slice(-1)),
    b = s.Materials[n],
    ids = ['place' + n, 'time' + n]
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(ids.map((k) => [k, s.Drafts[k]?.Answer || ''])),
  )
  const [show, setShow] = useState(false)
  const remaining = retry ? [id] : ids.filter((k) => !s.First[k])
  const wrong = ids.filter((k) => s.First[k] && !s.First[k].Correct)
  const [busy, setBusy] = useState(false)
  async function submit(keys: string[]) {
    window.dispatchEvent(new Event('study-stop'))
    setBusy(true)
    const inputs: Input[] = keys.map((ID) => ({ ID, Answer: choices[ID], Method: '选择' }))
    const view = await send({ Op: 'submit', Inputs: inputs, Mode: retry ? 'retry' : '' })
    setBusy(false)
    if (view && retry) go('item', 'place' + n)
  }
  return (
    <>
      <small>{b.Title} {ui('· 盲听')}</small>
      <h1>{b.TitleL}</h1>
      <p>{b.Situation}</p>
      <section>
        <Player s={s} send={send} track={'all' + n} label={ui('播放整条留言')} />
        <button
          onClick={() => {
            if (!show) void send({ Op: 'help', ID: id, Text: '看稿' })
            setShow(!show)
          }}
        >
          {show ? ui('收起文字') : ui('无声看稿 · 辅助')}
        </button>
        {show && <p lang="ja">{s.Items[id].Script}</p>}
      </section>
      {remaining.map((k) => (
        <section key={k}>
          <h2>{s.Items[k].Q}</h2>
          <div className="row">
            {s.Items[k].Opts.map((a) => (
              <button
                key={a}
                aria-pressed={choices[k] === a}
                onClick={() => {
                  setChoices({ ...choices, [k]: a })
                  void send({ Op: 'draft', Inputs: [{ ID: k, Answer: a }] }, false)
                }}
              >
                {a}
              </button>
            ))}
          </div>
        </section>
      ))}
      {remaining.length > 0 && (
        <div className="row">
          <button
            className="main"
            disabled={busy || remaining.some((k) => !choices[k])}
            onClick={() => submit(remaining)}
          >
            {retry ? ui('确认改选') : ui('核对答案')}
          </button>
          {remaining.length === 2 && (
            <button disabled={!choices[ids[0]] || busy} onClick={() => submit([ids[0]])}>
              {ui('只交地点')}
            </button>
          )}
        </div>
      )}
      {!retry && wrong.length > 0 && (
        <button className="main" onClick={() => go('deep', '' + n + s.Items[wrong[0]].Pos)}>
          {ui('重听漏掉的句子 · 第')} {s.Items[wrong[0]].Pos + 1} {ui('句')}
        </button>
      )}
      {!retry &&
        ids.map((k) => {
          const a = s.First[k],
            q = s.Items[k]
          if (!a) return null
          return (
            <section key={k}>
              <h2>
                {q.Q} ·{' '}
                {!a.Correct && s.Last[k].Correct
                  ? ui('首次答错，已纠正')
                  : a.Result + (a.Correct ? '答对' : '')}
              </h2>
              <p>
                {ui('首次')} {a.Answer} → {q.Answer} · {a.Aids?.join('、')}{' '}
                {a.Due && when(a.Due, s.Day) + '复核'}
              </p>
              <p>{q.Why}</p>
              <button onClick={() => go('deep', '' + n + q.Pos)}>{ui('回听第')} {q.Pos + 1} {ui('句')}</button>
            </section>
          )
        })}
      <div className="row">
        <button onClick={() => go('deep', '' + n + (wrong.length ? s.Items[wrong[0]].Pos : 0))}>
          {ui('逐句精听')}
        </button>
        <button onClick={() => open('voice' + n)}>{ui('换一条语音')}</button>
        <button onClick={() => go('review')}>{ui('回顾')}</button>
      </div>
    </>
  )
}
