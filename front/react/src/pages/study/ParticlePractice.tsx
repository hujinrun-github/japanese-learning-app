import { useInterfaceText } from '@/i18n/interfaceText'
import { Link, useSearchParams } from 'react-router-dom'
import { Recall, useWork } from './Practice'

const contexts = {
  time: {
    id: 1,
    label: '时间点',
    prompt: '七時（　）駅で会います。',
    intent: '你和朋友约在七点见面。',
    question: '句中空白处表示时间，应该用哪个助词？',
    why: '七時指约好的时间点，用「に」。駅是见面这个动作发生的地方，用「で」。',
  },
  place: {
    id: 2,
    label: '动作地点',
    prompt: '図書館（　）本を読みます。',
    intent: '你想告诉朋友在哪里读书。',
    question: '读书的地点用哪个助词？',
    why: '読みます是动作，动作发生的地点用「で」。如果说图书馆里有人，存在地点用「に」。',
  },
}
export function ParticlePractice({ topic }: { topic: 'observe' | 'time' | 'place' }) {
  const ui = useInterfaceText()

  const [params] = useSearchParams()
  const item = contexts[topic === 'observe' ? 'time' : topic]
  const work = useWork('particle:' + item.id + ':' + topic)
  const next = new URLSearchParams(params)
  next.set('focus', topic === 'place' ? 'time' : 'place')
  if (topic === 'observe') {
    next.set('focus', 'time')
    return (
      <div className="study">
        <h1>{ui('在车站碰面')}</h1>
        <section>
          <small>{ui('N5 · 语境观察')}</small>
          <h2 lang="ja">駅で友だちと会います。</h2>
          <p>{ui('先找到动作「会います」，再看动作发生在哪里。现在加上约好的时间。')}</p>
          <Link className="main" to={'/grammar?' + next}>
            {ui('试着补全约定')}
          </Link>
        </section>
      </div>
    )
  }
  return (
    <div className="study">
      <h1>{ui('助词辨析')}</h1>
      <section>
        <div className="coast-line">
          <small>N5 · {item.label}</small>
          <small>{work.w?.Aid ? ui('已看提示') : ui('独立尝试')}</small>
        </div>
        <h2 lang="ja">{item.prompt}</h2>
        <p>{item.intent}</p>
        {work.done ? (
          <Recall w={work.w} again={() => void work.act('retry')}>
            <p>{item.why}</p>
            <Link to={'/grammar?' + next}>
              {ui('换个语境 ·')} {topic === 'time' ? ui('图书馆') : ui('车站')}
            </Link>
          </Recall>
        ) : (
          <>
            <h3>{item.question}</h3>
            <div className="options">
              {['で', 'に'].map((x) => (
                <button key={x} lang="ja" aria-pressed={work.draft === x} onClick={() => work.change(x)}>
                  {x}
                </button>
              ))}
            </div>
            {work.w?.Aid ? (
              <p>{item.why}</p>
            ) : (
              <button onClick={() => void work.act('aid', '查看助词提示')}>{ui('看提示 · 记辅助')}</button>
            )}
            <button
              className="main"
              disabled={work.busy || !work.draft}
              onClick={() => void work.act('answer', work.draft)}
            >
              {ui('提交答案')}
            </button>
          </>
        )}
      </section>
    </div>
  )
}
