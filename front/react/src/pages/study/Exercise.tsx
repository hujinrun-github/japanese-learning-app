import {useInterfaceText} from '@/i18n/interfaceText'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { scoreSentenceDictation } from '../listening/sentenceDictation'
import { Player, Recorder } from './Media'
import { Excerpt, type Props } from './Studio'
import { words, forms, when, type Input, type Study } from './model'

export function Words({ s, open, go }: Props) {
  const ui = useInterfaceText()

  const [n, setN] = useState(0)
  const due = Object.entries(s.Due)
    .filter(([key, d]) => /^v[1-6]/.test(key) && d.Day <= s.Day)
    .sort((a, b) => Number(!!b[1].Weak) - Number(!!a[1].Weak) || a[1].Day.localeCompare(b[1].Day))
  const mixed = due.find(([key]) => s.Plan.Next[key])
  return (
    <>
      <h1>{ui('车站里的三个词')}</h1>
      <div className="row">
        {words.map((w, i) => (
          <button key={w} aria-pressed={n === i} onClick={() => setN(i)}>
            {w}
          </button>
        ))}
      </div>
      <section>
        <small>{ui('先看场景，再试着回忆')}</small>
        <h2>{words[n]}</h2>
        <div className="row">
          {forms.map((f, i) => (
            <button key={f} onClick={() => open('v' + i + n)}>
              {f}
            </button>
          ))}
        </div>
      </section>
      <h2>{ui('六项能力')}</h2>
      {words.map((w, i) => (
        <section key={w}>
          <h3>{w}</h3>
          <div className="cells">
            {forms.slice(1, 7).map((f, j) => {
              const key = 'v' + (j + 1) + i,
                d = s.Due[key]
              return (
                <button key={f} onClick={() => open(s.Plan.Next[key] || key)}>
                  {f}
                  <br />
                  <small>
                    {d ? (d.Weak ? '待复核' : d.Reason) + ' · ' + when(d.Day, s.Day) : ui('未评估')}
                  </small>
                </button>
              )
            })}
          </div>
        </section>
      ))}
      <div className="row">
        {mixed ? (
          <button onClick={() => open(s.Plan.Next[mixed[0]])}>{ui('混合复习 · 先练到期弱项')}</button>
        ) : (
          due.length > 0 && <button onClick={() => go('review')}>{ui('待新题 · 自选原句回练')}</button>
        )}
        <Link to="/words/review?level=all">{ui('原词库评级')}</Link>
      </div>
      <p>{ui('能力练习与旧词库评级分开记录。达到原词量目标后仍可加练。')}</p>
    </>
  )
}

// The original dictation scorer needs a reference. It runs only after the
// server has locked the answer and released the sentence, never on a draft.
function DictationScore({
  source,
  answer,
  fallback,
}: {
  source: string
  answer: string
  fallback: number
}) {
  const ui = useInterfaceText()

  const [score, setScore] = useState(fallback)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    const tokens = source
      .split(/(\[[^\]]+\])/)
      .filter(Boolean)
      .map((part) => {
        if (!part.startsWith('[')) return { surface: part, reading: '' }
        const [surface, reading] = part.slice(1, -1).split('/')
        return { surface, reading }
      })
    scoreSentenceDictation(tokens, answer)
      .then((value) => {
        if (active && value != null) setScore(value)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [source, answer])
  return (
    <>
      <span>{ui('听写评分')} {score} / 100</span>
      {failed && (
        <span role="alert">
          {ui('词典未加载，首答已保存。')}<button onClick={() => location.reload()}>{ui('重新载入词典')}</button>
        </span>
      )}
    </>
  )
}

export function Feedback({ s, id }: { s: Study; id: string }) {
  const ui = useInterfaceText()

  const a = s.First[id],
    q = s.Items[id],
    last = s.Last[id]
  if (!a) return null
  if (q.Reading && !s.First['proof' + q.NBook]) return <p>{ui('已提交大意。选好证据后再看解析。')}</p>
  return (
    <section className="feedback" role="status">
      <small>
        {a.Day} · {a.Method} {a.Early ? ui('提前加练') : !a.New ? ui('已见情境 · 复练') : ''}
      </small>
      <h2>
        {a.Result}
        {a.Correct ? ui('答对') : ''}
        {!a.Correct && last.Correct ? ui('· 首次答错，已纠正') : ''}
      </h2>
      <p>
        {a.Aids?.join(' · ')} {a.Due && '下次 ' + when(a.Due, s.Day)}
      </p>
      {a.Self ? (
        <>
          <p>{ui('初稿')}　{a.Draft}</p>
          <p>{ui('定稿')}　{a.Final || a.Draft}</p>
          <p>{q.Checks?.map((name, i) => name + (a.Checks?.[i] ? ' ✓' : ' 待练')).join(' · ')}</p>
        </>
      ) : (
        <>
          <p>{ui('首答')}　{a.Reveal ? ui('暂时不会') : a.Answer}</p>
          {!last.First && (
            <p>
              {ui('本次')}　{last.Answer} · {last.Correct ? ui('正确') : ui('需再练')}
            </p>
          )}
          <p lang="ja">{q.Answer}</p>
        </>
      )}
      {a.Score >= 0 && (
        <p>
          {q.Dict && !a.Reveal ? (
            <DictationScore
              source={s.Materials[q.NBook].L[q.Pos]?.[0] || q.Answer}
              answer={a.Answer}
              fallback={a.Score}
            />
          ) : (
            <>{ui('读音对齐')} {a.Score} / 100</>
          )}
          　{a.Correction}
        </p>
      )}
      <p>{q.Why}</p>
      {q.Source && <p lang="ja">{q.Source}</p>}
      {q.Reading && q.Pos >= 0 && <p>{ui('证据 · 第')} {q.Pos + 1} {ui('句')}</p>}
    </section>
  )
}
export function Exercise(props: Props & { id: string; retry: boolean }) {
  const ui = useInterfaceText()

  const { s, send, id, retry, go, open } = props,
    q = s.Items[id]
  const first = s.First[id],
    result = !!first && !retry,
    initial = s.Drafts[id]
  const [answer, setAnswer] = useState(initial?.Answer || s.Originals[id] || '')
  const [checks, setChecks] = useState(initial?.Checks || [])
  const [method, setMethod] = useState(initial?.Method || '键入')
  const [covered, setCovered] = useState(false)
  const [show, setShow] = useState(false),
    [busy, setBusy] = useState(false)
  const [tiles, setTiles] = useState<string[]>(() => initial?.Tiles || [])
  const lock = useRef(false),
    ime = useRef(false)
  const card = s.Cards[id],
    compared = !!s.Originals[id]
  const word = /^v\d\d/.test(id)
  function draft(text: string, how = '键入', items = checks, parts: string[] = []) {
    setAnswer(text)
    setMethod(how)
    setChecks(items)
    void send(
      { Op: 'draft', Inputs: [{ ID: id, Answer: text, Method: how, Checks: items, Tiles: parts }] },
      false,
    )
  }
  async function help(text: string) {
    if (await send({ Op: 'help', ID: id, Text: text })) setShow(true)
  }
  function tile(values: string[]) {
    setTiles(values)
    draft(values.join(''), '拼句', checks, values)
  }
  async function submit(value = answer, reveal = false) {
    if (lock.current || ime.current || (!value.trim() && !reveal)) return
    lock.current = true
    window.dispatchEvent(new Event('study-stop'))
    setBusy(true)
    const input: Input = {
      ID: id,
      Answer: value,
      Checks: checks,
      Reveal: reveal,
      Method: q.Self ? '自评' : q.Opts ? '选择' : method,
      Final: q.Self ? answer : '',
    }
    const v = await send({ Op: 'submit', Mode: retry ? 'retry' : '', Inputs: [input] })
    if (v && retry) go('item', id)
    setBusy(false)
    lock.current = false
  }
  function flip() {
    void help('翻面')
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        ime.current ||
        e.repeat ||
        result ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        busy
      )
        return
      const el = e.target as HTMLElement
      if (el.matches('input,textarea,select')) return
      if (el.matches('button,a') && (e.key === 'Enter' || e.code === 'Space')) return
      const pick = q.Opts?.[Number(e.key) - 1]
      if (pick) draft(pick, '选择')
      if (e.key === 'Enter' && !q.Self && !q.Card && answer) void submit()
      if (e.code === 'Space' && q.Card && !card) {
        e.preventDefault()
        flip()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })
  const options = q.Opts?.map((o, i) => (
    <button key={o} aria-pressed={answer === o} onClick={() => draft(o, '选择')}>
      {i + 1}　{o}
    </button>
  ))
  const textInput = (
    <input
      aria-label={ui('输入答案')}
      lang="ja"
      placeholder={ui('输入答案')}
      value={answer}
      maxLength={240}
      onChange={(e) => draft(e.target.value)}
      onCompositionStart={() => (ime.current = true)}
      onCompositionEnd={() => (ime.current = false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && !e.repeat)
          void submit()
      }}
    />
  )
  const feedback = (
    <>
      <Feedback id={id} s={s} />
      {id.startsWith('proof') && <Feedback id={'gist' + q.NBook} s={s} />}
      <div className="row">
        {id.startsWith('gist') && (
          <button className="main" onClick={() => open('proof' + q.NBook)}>
            {ui('从原文找依据')}
          </button>
        )}
        {q.Card && <button onClick={() => open('v5' + q.N)}>{ui('用默写主动回忆')}</button>}
        {s.Plan.Next[q.Target] && <button onClick={() => open(s.Plan.Next[q.Target])}>{ui('换题检验')}</button>}
        {!q.Self && !q.Card && <button onClick={() => go('retry', id)}>{ui('遮答重做')}</button>}
        <button onClick={() => go('review')}>{ui('回顾')}</button>
      </div>
    </>
  )
  return (
    <>
      {word && (
        <img
          className="vignette"
          src={'/study/' + ['coast', 'ink', 'night'][s.Prefs.Theme] + '.svg'}
          alt=""
        />
      )}
      <small>
        {q.Scope || ui('日本語 · 单练')} {q.Exposed && ' · 已看过约定，本次用于复练'}
      </small>
      <h1>{q.Title}</h1>
      {word && (
        <div className="row">
          {forms.map((f, i) => (
            <button key={f} aria-pressed={i === q.F} onClick={() => open('v' + i + q.N)}>
              {f}
            </button>
          ))}
        </div>
      )}
      {result ? (
        feedback
      ) : (
        <section>
          {q.Body && (
            <h2 className="prompt" lang="ja">
              {q.Body}
            </h2>
          )}
          {q.Observe && (
            <>
              <p>八時に · 用「に」标记时间。学校で · 用「で」标记动作发生的地点。</p>
              <p>友だちは学校にいます。表示存在的地点用「に」。</p>
            </>
          )}
          <p>{q.Q}</p>
          {q.Track && <Player track={q.Track} s={s} send={send} echo={q.Shadow} loop={q.Dict} />}
          {q.Sound && !q.Self && (
            <button onClick={() => (show ? setShow(false) : help('看稿'))}>
              {show ? ui('收起原文') : ui('无声看稿 · 辅助')}
            </button>
          )}
          {q.Card ? (
            <>
              {!card ? (
                <button className="main" onClick={flip}>
                  {ui('翻面看答案')}
                </button>
              ) : (
                <>
                  <h2>
                    {card.p} ＋ 口　{card.r} ＋ ぐち
                  </h2>
                  <p>
                    {card.k} · {card.cn}
                  </p>
                  <p>{card.teach}</p>
                  <p lang="ja">{card.ex}</p>
                  <p>{card.cnex}</p>
                  {!s.Prefs.Quiet &&
                    s.Prefs.Route !== 2 &&
                    [card.key, 'mora' + q.N, 'phrase' + q.N].map((t, i) => (
                      <Player
                        key={t}
                        track={t}
                        s={s}
                        send={send}
                        label={['词音', '分段读音', '例句'][i]}
                      />
                    ))}
                  <div className="row">
                    {q.Self ? (
                      <>
                        <button onClick={() => submit('需练')}>{ui('还不熟')}</button>
                        <button onClick={() => submit('会用')}>{ui('记得')}</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => submit('学过')}>{ui('学过了')}</button>
                        <button onClick={() => submit('已知')}>{ui('已知，跳过')}</button>
                      </>
                    )}
                  </div>
                </>
              )}
            </>
          ) : q.Self ? (
            <>
              {q.Speak && (
                <>
                  {!q.Shadow &&
                    !covered &&
                    ['beat1', 'beat2', 'beat3', 'ask'].map((track, i) => (
                      <Player
                        key={track}
                        track={track}
                        send={send}
                        s={s}
                        label={['うん、十時に', '西口で', '会おう', '交换角色'][i]}
                      />
                    ))}
                  {!q.Shadow && (
                    <button onClick={() => setCovered(!covered)}>
                      {covered ? ui('再听分段') : ui('遮住分段，交换角色')}
                    </button>
                  )}
                  {covered && <Player s={s} send={send} track="ask" label={ui('听朋友提问')} />}
                  <Recorder limit={q.Shadow ? 20 : 15} />
                </>
              )}
              {!q.Speak && (
                <textarea
                  maxLength={600}
                  value={answer}
                  aria-label={compared ? ui('定稿') : ui('初稿')}
                  placeholder={ui('用自己的话表达')}
                  onChange={(e) => draft(e.target.value)}
                />
              )}
              <div className="row">
                {!compared && (
                  <button
                    disabled={!answer.trim() && !q.Speak}
                    className="main"
                    onClick={() =>
                      send({
                        Op: 'compare',
                        Inputs: [{ ID: id, Answer: q.Speak ? '已口头回答' : answer }],
                      })
                    }
                  >
                    {q.Speak ? ui('已口头回答，开始对照') : ui('保存初稿并对照')}
                  </button>
                )}
                <button onClick={() => (show ? setShow(false) : help('看示范'))}>
                  {show ? ui('遮住示范') : ui('看示范')}
                </button>
              </div>
              {(show || compared) && (
                <>
                  <p>{q.Answer}</p>
                  {!q.Speak && (
                    <button onClick={() => draft(answer + q.Answer, '插入提示')}>{ui('插入提示')}</button>
                  )}
                </>
              )}
              {compared && (
                <>
                  <p>{ui('初稿')}　{s.Originals[id]}</p>
                  {q.Checks.map((label, i) => (
                    <label key={label}>
                      <input
                        type="checkbox"
                        checked={!!checks[i]}
                        onChange={() =>
                          draft(
                            answer,
                            method,
                            q.Checks.map((_, j) => (j === i ? !checks[j] : !!checks[j])),
                          )
                        }
                      />
                      {label}
                    </label>
                  ))}
                  <div className="row">
                    <button onClick={() => submit('需练')}>{ui('还需练习')}</button>
                    <button
                      disabled={!q.Checks.every((_, i) => checks[i])}
                      onClick={() => submit('会用')}
                    >
                      {ui('自评会用')}
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            !q.Observe && (
              <>
                {q.Opts ? (
                  <div className="options">{options}</div>
                ) : (
                  <>
                    {q.Dict && (
                      <div className="row">
                        <button
                          onClick={() => {
                            setMethod('键入')
                            setAnswer('')
                          }}
                        >
                          {ui('键盘听写')}
                        </button>
                        <button
                          onClick={() => {
                            void help('词块拼句')
                            tile([])
                          }}
                        >
                          {ui('词块拼句')}
                        </button>
                      </div>
                    )}
                    {q.Tiles && (!q.Dict || method === '拼句') ? (
                      <>
                        <h2
                          aria-live="polite"
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={(event) => {
                            event.preventDefault()
                            const part = event.dataTransfer.getData('text/plain')
                            if (q.Tiles?.includes(part) && !tiles.includes(part)) tile([...tiles, part])
                          }}
                        >
                          {answer || ui('点选词块组句')}
                        </h2>
                        <div className="row">
                          {q.Tiles.map((part) => (
                            <button
                              key={part}
                              draggable={!tiles.includes(part)}
                              onDragStart={(event) => event.dataTransfer.setData('text/plain', part)}
                              disabled={tiles.includes(part)}
                              onClick={() => tile([...tiles, part])}
                            >
                              {part}
                            </button>
                          ))}
                          <button onClick={() => tile(tiles.slice(0, -1))}>{ui('撤回')}</button>
                          <button onClick={() => tile([])}>{ui('清空')}</button>
                        </div>
                      </>
                    ) : (
                      textInput
                    )}
                    {q.Parts && (
                      <div className="row">
                        {q.Parts.map((part, i) => (
                          <button key={i} onClick={() => draft(answer + part, '点拍')}>
                            {part}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {show && <p>{q.Script || q.Hint || ui('请回想关键词，注意前后变化。')}</p>}
                <div className="row">
                  <button className="main" disabled={busy || !answer.trim()} onClick={() => submit()}>
                    {ui('核对答案')}
                  </button>
                  {q.Reading && (
                    <button
                      onClick={async () => {
                        if (await send({ Op: 'help', Book: q.NBook, Text: '回看正文' }))
                          go('read', String(q.NBook))
                      }}
                    >
                      {ui('回看正文')}
                    </button>
                  )}
                  {!q.Sound && <button onClick={() => help('提示')}>{ui('提示')}</button>}
                  <button disabled={busy} onClick={() => submit('', true)}>
                    {ui('暂时不会，揭晓')}
                  </button>
                </div>
              </>
            )
          )}
        </section>
      )}
      {result && <Excerpt s={s} send={send} id={id} />}
      {q.Dict || q.Shadow ? (
        <button onClick={() => go('deep', '' + q.NBook + q.Pos)}>{ui('返回精听')}</button>
      ) : null}
    </>
  )
}
