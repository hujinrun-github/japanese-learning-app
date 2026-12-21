import { useInterfaceText } from '@/i18n/interfaceText'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Lesson } from '@/types/api'
import { Recall, useWork } from './Practice'
import { withBack } from './library'
import { DictionaryButton } from '../search/ContextualSearch'

const comprehension = [
  {
    title: '私の一日',
    proof: '毎朝、七時に起きます。',
    index: 0,
    intent: '读懂早晨的安排',
    question: '主人公每天几点起床？',
    options: ['八時半', '七時', '十一時'],
    why: '七時对应「起きます」。八時半是去学校的时间，十一時是睡觉的时间。',
  },
  {
    title: 'はじめまして',
    proof: '東京大学の三年生です。',
    index: 2,
    intent: '读懂田中的自我介绍',
    question: '田中是大学几年级的学生？',
    options: ['二年生', '一年生', '三年生'],
    why: '「三年生」说明年级。「田中と申します」只说明了姓名。',
  },
]
export function ReadingPractice({
  lesson,
  anchor,
  children,
}: {
  lesson: Lesson
  anchor: string | null
  children: React.ReactNode
}) {
  const ui = useInterfaceText()

  const { pathname, search, hash } = useLocation()
  const pos = anchor ? Number(anchor.split('-')[1]) : undefined
  const sentences = lesson.sentences || []
  const text = (i: number) =>
    sentences
      .find((x) => x.index === i)
      ?.tokens.map((t) => t.surface)
      .join('') || ''
  const item = comprehension.find((q) => q.title === lesson.title && text(q.index) === q.proof)
  const index = item?.index ?? pos ?? 0
  const selectedLine = sentences.find((s) => s.index === (pos ?? index))
  const point = selectedLine?.index ?? 0
  const detail = useWork('detail:' + lesson.id + ':' + index)
  const evidence = useWork('lesson:' + lesson.id + ':' + index)
  const read = useWork('lesson:' + lesson.id + ':0')
  const params = new URLSearchParams(search)
  const returning =
    params.get('mode') !== 'text' &&
    (params.get('back')?.startsWith('/study?view=') || params.get('mode') === 'detail')
  const sourceLine = (index: number) => {
    const next = new URLSearchParams(search)
    if (returning) next.set('mode', 'text')
    return pathname + (next.size ? '?' + next : '') + '#sentence-' + index
  }
  const [mode, change] = useState(
    item &&
      (detail.w?.Step || evidence.w?.Step) &&
      (returning || (!anchor && (!detail.done || !evidence.done)))
      ? 'quiz'
      : anchor
        ? 'deep'
        : 'read',
  )
  const back = pathname + search + hash
  const listen = withBack('/listening/' + lesson.id + (pos !== undefined ? '?sentence=' + pos : ''), back)
  if (pos !== undefined && !selectedLine)
    return (
      <div role="alert">
        {ui('这篇课文没有第')} {pos + 1} {ui('句。')}
        <Link to={pathname}>{ui('查看原篇')}</Link>
      </div>
    )
  if (!read.store) return <>{children}</>
  async function restart() {
    if (detail.done && !(await detail.act('retry'))) return
    if (evidence.done) await evidence.act('retry')
  }
  async function reveal() {
    if (mode === 'quiz') {
      if (!detail.done) await detail.act('aid', '回看正文')
      if (!evidence.done) await evidence.act('aid', '回看正文')
    }
    change('deep')
  }
  return (
    <>
      {mode !== 'quiz' && (
        <div className="coast-actions">
          <button aria-pressed={mode === 'read'} onClick={() => change('read')}>
            {ui('泛读')}
          </button>
          <button aria-pressed={mode === 'deep'} onClick={reveal}>
            {ui('逐句精读')}
          </button>
          <Link to={listen}>{ui('同篇听力')}</Link>
        </div>
      )}
      {mode !== 'quiz' &&
        (mode === 'read' ? (
          <article className="coast-block">
            {sentences.map((line) => (
              <Link key={line.index} className="read-line" lang="ja" to={sourceLine(line.index)}>
                {text(line.index)}
              </Link>
            ))}
          </article>
        ) : (
          children
        ))}
      {item ? (
        mode !== 'quiz' ? (
          <section className="coast-feedback">
            <h3>{item.intent}</h3>
            <p>
              {ui('读完能回答吗？')} {item.question}
            </p>
            <div className="coast-actions">
              <button className="coast-primary" onClick={() => change('quiz')}>
                {detail.done && evidence.done ? ui('查看理解与证据') : ui('收起原文，回想大意')}
              </button>
            </div>
          </section>
        ) : (
          <section className="coast-block">
            {detail.done && evidence.done ? (
              <>
                <h2>{item.question}</h2>
                <Recall w={detail.w}>
                  <p>{item.why}</p>
                </Recall>
                <h3>
                  {ui('证据 · 第')} {index + 1} {ui('句')}
                </h3>
                <Recall w={evidence.w} again={restart}>
                  <p>{sentences.find((s) => s.index === index)?.chinese}</p>
                </Recall>
                <Link to={sourceLine(index)} onClick={() => change('deep')}>
                  {ui('回到原句')}
                </Link>
              </>
            ) : !detail.done ? (
              <>
                <small>{ui('1 / 2 · 阅读理解')}</small>
                <h2>{item.question}</h2>
                <div className="coast-actions answers">
                  {item.options.map((x) => (
                    <button
                      key={x}
                      lang="ja"
                      aria-pressed={detail.draft === x}
                      onClick={() => detail.change(x)}
                    >
                      {x}
                    </button>
                  ))}
                  <button
                    className="coast-primary"
                    disabled={detail.busy || !detail.draft}
                    onClick={() => void detail.act('answer', detail.draft)}
                  >
                    {ui('提交理解，找证据')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <small>2 / 2 · {item.question}</small>
                <h2>{ui('哪一句能回答这个问题？')}</h2>
                <div className="coast-actions answers">
                  {sentences.map((x) => (
                    <button
                      key={x.index}
                      lang="ja"
                      aria-pressed={evidence.draft === text(x.index)}
                      onClick={() => evidence.change(text(x.index))}
                    >
                      {x.index + 1}　{text(x.index)}
                    </button>
                  ))}
                  <button
                    className="coast-primary"
                    disabled={evidence.busy || !evidence.draft}
                    onClick={() => void evidence.act('answer', evidence.draft)}
                  >
                    {ui('核对证据')}
                  </button>
                </div>
              </>
            )}
            <button onClick={reveal}>
              {detail.done && evidence.done ? ui('逐句精读') : ui('回看正文 · 记辅助')}
            </button>
          </section>
        )
      ) : (
        <p>{ui('本篇暂缺配套理解题。可以泛读、逐句对照或记录已读。')}</p>
      )}
      {mode !== 'quiz' && (
        <div className="coast-actions">
          <button disabled={read.busy || read.w?.Read} onClick={() => read.act('read')}>
            {read.w?.Read ? ui('已读') : ui('只记已读')}
          </button>
          <small>{ui('单独记录，不改变逐句译文和理解成绩。')}</small>
        </div>
      )}
      {mode === 'deep' && selectedLine && (
        <section className="coast-block">
          <h2>
            {ui('第')} {point + 1} {ui('句 · 摘录')}
          </h2>
          <p lang="ja">{text(point)}</p>
          <div className="coast-actions">
            <DictionaryButton text={text(point)} />
            <Link
              to={
                '/notes/new?' +
                new URLSearchParams({ source: pathname + '#sentence-' + point, excerpt: text(point) })
              }
            >
              {ui('记原句笔记')}
            </Link>
          </div>
          <p>{ui('点词查找对应练习')}</p>
          <div className="coast-actions">
            {selectedLine.tokens
              .filter((x) => /[一-龥ぁ-んァ-ヶ]/.test(x.surface))
              .map((x, i) => (
                <Link
                  key={i}
                  lang="ja"
                  to={withBack(
                    '/search?type=words&q=' + encodeURIComponent(x.surface),
                    pathname + search + '#sentence-' + point,
                  )}
                >
                  {x.surface}
                </Link>
              ))}
          </div>
        </section>
      )}
    </>
  )
}
