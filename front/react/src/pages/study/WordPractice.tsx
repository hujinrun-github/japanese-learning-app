import { useInterfaceText } from '@/i18n/interfaceText'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { apiFetch } from '@/api/client'
import type { Word, WordCard } from '@/types/api'
import { FavoriteButton } from '../favorites/FavoriteButton'
import { ErrataButton } from '@/components/ui/ErrataButton'
import { DailyPracticeProgress } from '@/components/ui/DailyPracticeProgress'
import { useDailyPracticeProgress } from '@/hooks/useDailyPracticeProgress'
import { useLookup } from '../search/useLookup'
import { forms } from './model'
import { Recall, useLibrary, useWork } from './Practice'
import { WordAbility } from './entry'
import { withBack } from './library'

export function WordPractice() {
  const ui = useInterfaceText()

  const [p, set] = useSearchParams(),
    id = p.get('word_id'),
    scope = p.get('queue') === 'new' ? 'new' : 'review',
    level = p.get('level') || (scope === 'review' ? 'all' : 'N5')
  const limit = Number(p.get('limit')),
    query =
      'level=' +
      encodeURIComponent(level) +
      '&queue=' +
      scope +
      (limit > 0 && limit <= 200 ? '&limit=' + limit : '')
  const session = useLibrary()
  const state = session?.state
  const { result, retry } = useLookup<Word | Pick<WordCard, 'word'>[]>(
    id !== null ? '/api/v1/words/' + encodeURIComponent(id) : '/api/v1/words/queue?' + query + '&view=cards',
  )
  const [index, move] = useState(0)
  const form = Number(p.get('form') ?? (p.get('mode') === 'dictation' ? 5 : 3))
  const queue =
    result.status !== 'ready'
      ? []
      : Array.isArray(result.data)
        ? result.data.map((x) => x.word)
        : result.data
          ? [result.data]
          : []
  // A submitted new word drops out of the server queue before the learner rates it.
  // Pin the actual card across refresh and never substitute the next entry for it.
  const pin = !id ? p.get('at') : null
  const missing = pin !== null && result.status === 'ready' && !queue.some((x) => String(x.id) === pin)
  const pinned = useLookup<Word>(missing ? '/api/v1/words/' + encodeURIComponent(pin) : null)
  const selected =
    pin === null
      ? null
      : (queue.find((x) => String(x.id) === pin) ??
        (pinned.result.status === 'ready' && String(pinned.result.data?.id) === pin
          ? pinned.result.data
          : null))
  const words = selected ? [selected, ...queue.filter((x) => x.id !== selected.id)] : queue
  const word = pin !== null ? selected : words[index]
  const waitingForWork = !!session && (!state ||
    (state.ReviewWordID !== undefined && !!word && word.id !== state.ReviewWordID))
  // The progress counter may aggregate other modules. Let the card mount first.
  const [showProgress, setShowProgress] = useState(false)
  useEffect(() => {
    if (waitingForWork || result.status !== 'ready') {
      setShowProgress(false)
      return
    }
    const frame = requestAnimationFrame(() => setShowProgress(true))
    return () => cancelAnimationFrame(frame)
  }, [waitingForWork, result.status])
  const { progress, refreshProgress } = useDailyPracticeProgress('word', showProgress)
  function pinCard(current?: Word, advance = false) {
    const params = new URLSearchParams(p)
    if (advance && limit > 1) params.set('limit', String(limit - 1))
    if (current) params.set('at', String(current.id))
    else params.delete('at')
    set(params, { replace: true })
  }
  useEffect(() => {
    if (!id && pin === null && word && index === 0 && (!session || state)) pinCard(word)
  }, [word?.id, pin, id, index, !!state])
  function next() {
    if (id || words.length <= 1 || limit === 1) {
      refreshProgress()
      move(words.length)
      if (!id) pinCard()
      return
    }
    // A reduced limit already changes the lookup URL.
    if (!(limit > 1 && limit <= 200)) retry()
    pinCard(words[1], true)
  }
  function update(k: string, v: string) {
    const next = new URLSearchParams(p)
    next.set(k, v)
    if (k !== 'form') {
      next.delete('word_id')
      next.delete('at')
      next.delete('limit')
      move(0)
    }
    if (next.get('level') === 'all' && next.get('queue') === 'new') next.set('level', 'N5')
    set(next, { replace: true })
  }
  useEffect(() => {
    move(0)
  }, [id, query])
  const mode = Number.isInteger(form) && form >= 0 && form < 8 ? form : 3
  return (
    <div className="study">
      <div className="coast-line">
        <h1>
          {ui('单词 ·')} {ui(forms[mode])}
        </h1>
        {word && (
          <span>
            {index + 1} / {words.length}
          </span>
        )}
      </div>
      <DailyPracticeProgress progress={progress} />
      <details open={!word && result.status === 'ready'}>
        <summary>
          {id
            ? ui('指定词条')
            : (level === 'all' ? ui('全部级别') : level) +
              ' · ' +
              ui(scope === 'new' ? '学新词' : '到期复习')}
          {' · '}
          {ui('选择词库')}
        </summary>
        <div className="row">
          {['all', 'N5', 'N4', 'N3', 'N2', 'N1'].map((l) => (
            <button
              key={l}
              aria-pressed={l === level}
              disabled={l === 'all' && scope === 'new'}
              onClick={() => update('level', l)}
            >
              {l === 'all' ? ui('全部') : l}
            </button>
          ))}
        </div>
        <div className="row">
          <button onClick={() => update('queue', 'review')}>{ui('复习单词')}</button>
          {(word || scope !== 'review') && (
            <button onClick={() => update('queue', 'new')}>{ui('学新词')}</button>
          )}
          <Link to="/search?type=words">{ui('搜索指定词')}</Link>
        </div>
      </details>
      {result.status === 'loading' || (missing && pinned.result.status === 'loading') ? (
        <p role="status">{ui('正在准备词卡…')}</p>
      ) : result.status === 'error' || (pin !== null && !selected) || (id && words[0]?.id !== Number(id)) ? (
        <section role="alert">
          {ui('原词暂不可用，未更换材料。')}
          <button onClick={missing ? pinned.retry : retry}>{ui('重试')}</button>
        </section>
      ) : word && waitingForWork ? (
        <p role="status">{ui('正在读取学习记录…')}</p>
      ) : !word ? (
        <section>
          <h2>
            {words.length
              ? ui('本轮已完成')
              : scope === 'new'
                ? ui('这个级别暂无新词')
                : ui('当前没有到期词')}
          </h2>
          <div className="row">
            {scope === 'review' && <button onClick={() => update('queue', 'new')}>{ui('学新词')}</button>}
            <Link to="/study?view=review">{ui('回顾')}</Link>
            <Link to="/study?view=solo">{ui('自选材料')}</Link>
          </div>
        </section>
      ) : (
        <>
          <div className="row">
            {forms.map((label, i) => (
              <button
                key={label}
                aria-pressed={mode === i}
                onClick={() => {
                  update('form', String(i))
                }}
              >
                {ui(label)}
              </button>
            ))}
          </div>
          <WordTask key={word.id + ':' + mode} word={word} mode={mode} next={next} />
        </>
      )}
    </div>
  )
}

function WordTask({ word, mode, next }: { word: Word; mode: number; next: () => void }) {
  const ui = useInterfaceText()

  const { id, reading, meaning, audio_url } = word,
    spell = word.kanji_form || reading
  const idKey = 'word:' + id + ':' + mode
  const work = useWork(idKey),
    { w, draft, done, act, busy, change } = work
  const audio = mode === 2 || mode === 4
  const [mediaFailed, fail] = useState(false)
  const [flipped, flip] = useState(false)
  const [rating, setRating] = useState(''),
    [error, setError] = useState('')
  const request = useRef('')
  const [failedRating, markFailedRating] = useState('')
  const example = word.examples?.find((x) => x.japanese.includes(spell))
  const paths = [
    '结合例句读一遍',
    '选出这个词的意思',
    '听音后写出词形',
    '写出假名读音',
    '听音写词形或假名',
    '看意思默写日文',
    '把这个词填回原句',
    '先回忆，再翻面',
  ]
  const choices = useLookup<Pick<WordCard, 'word'>[]>(
    mode === 1 ? '/api/v1/words/queue?level=' + word.jlpt_level + '&queue=new&limit=5&view=cards' : null,
  )
  const options = Array.from(
    new Set([
      meaning,
      ...(choices.result.status === 'ready' ? (choices.result.data || []).map((x) => x.word.meaning) : []),
    ]),
  ).slice(0, 4)
  options.push(...options.splice(0, id % options.length))
  useEffect(() => {
    if (mode === 0 && !done && work.store?.state?.Seen?.['word:' + id] !== work.store?.state?.Day)
      void act('seen')
  }, [mode, id])
  const disabled = (audio && (!audio_url || mediaFailed || !w?.Heard)) || (mode === 6 && !example)
  const reveal = done || mode === 0 || flipped
  const answer = async (text: string) => {
    if (busy || disabled || done || !text.trim()) return
    const saved = await act('answer', text)
    if (saved)
      apiFetch('POST', '/api/v1/words/' + id + '/seen').catch(() =>
        setError('已保存作答，词库已见状态暂未同步。'),
      )
  }
  async function rate(value: string) {
    if (rating) return
    setRating(value)
    setError('')
    request.current ||= crypto.randomUUID()
    try {
      await apiFetch('POST', '/api/v1/words/' + id + '/rate', { rating: value, request_id: request.current })
      next()
    } catch {
      markFailedRating(value)
      setError('评级尚未确认，请重试同一评级。')
      setRating('')
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.isComposing ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return
      if (!done && mode === 1 && options[Number(e.key) - 1]) change(options[Number(e.key) - 1])
      if (e.key === ' ' && mode === 7 && !flipped && !done && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        void turn()
      }
      if (e.key === 'Enter' && !done && mode === 1 && !(e.target instanceof HTMLButtonElement))
        void answer(draft)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function turn() {
    if (await act('aid', '翻卡')) flip(true)
  }
  return (
    <>
      <section>
        {done && <h3>{ui('查看记录 · 原题与首答')}</h3>}
        {w?.Step === 'retry' && (
          <div className="coast-line">
            <small>{ui('原题回练 · 不计新题，保留首答')}</small>
            <Link to="/study?view=review">{ui('暂时跳过')}</Link>
          </div>
        )}
        <div className="coast-line">
          <small>
            {word.jlpt_level} · {ui(paths[mode])}
          </small>
          <FavoriteButton target={{ kind: 'word', key: String(id) }} />
        </div>
        {(!audio || reveal) && (
          <h2 className="prompt" lang="ja">
            {reveal || ![5, 6].includes(mode)
              ? spell
              : mode === 5
                ? meaning
                : example?.japanese.split(spell).join('＿＿')}
          </h2>
        )}
        {mode === 6 && !example && <p>{ui('原词没有可填空的例句，运用保留待练。可以选择拼读。')}</p>}
        {audio || reveal ? (
          <>
            {audio_url && !mediaFailed ? (
              <audio
                controls
                preload="metadata"
                src={audio_url}
                onError={() => fail(true)}
                onEnded={(e) => {
                  if (
                    audio &&
                    !done &&
                    e.currentTarget.played.length === 1 &&
                    e.currentTarget.played.start(0) < 0.08 &&
                    e.currentTarget.played.end(0) >= e.currentTarget.duration - 0.08
                  )
                    void act('heard')
                }}
              />
            ) : (
              <p>
                {audio ? ui('原音频不可用，听音待练。可改练认义或拼读。') : ui('暂无原声，可按读音朗读。')}
                {mediaFailed && <button onClick={() => fail(false)}>{ui('重试音频')}</button>}
              </p>
            )}
          </>
        ) : null}
        {reveal && (
          <>
            <p lang="ja">
              {reading}　{word.part_of_speech}
            </p>
            <p>{meaning}</p>
            {word.examples?.slice(0, 2).map((x) => (
              <div key={x.japanese}>
                <p lang="ja">{x.japanese}</p>
                <small>{x.chinese}</small>
              </div>
            ))}
            <div className="row">
              <Link to={withBack('/search/words/' + id, location.pathname + location.search)}>
                {ui('查看词条')}
              </Link>
              <ErrataButton
                module="word"
                itemKey={id + ':' + (mode === 5 ? 'dictation' : 'reading')}
                label={spell}
              />
            </div>
          </>
        )}
        {done ? (
          <>
            <Recall
              w={w}
              again={() => {
                flip(false)
                void act('retry')
              }}
            >
              {w?.First.Result === '错误' && mode === 3 && (
                <p>
                  {ui('对照假名，注意第')}{' '}
                  {Array.from(reading).findIndex((c, i) => w.First.Answer[i] !== c) + 1 || reading.length + 1}{' '}
                  {ui('拍。')}
                </p>
              )}
            </Recall>
            <h3>{ui('词级评级')}</h3>
            <small>{ui('确认评级后才计入词量。六项能力分别记录。')}</small>
            <div className="row">
              {['hard', 'normal', 'easy'].map((value, i) => (
                <button
                  key={value}
                  disabled={!!rating || (!!failedRating && value !== failedRating)}
                  onClick={() => rate(value)}
                >
                  {ui(['还不熟', '熟悉', '已掌握'][i])}
                </button>
              ))}
            </div>
          </>
        ) : mode === 0 ? (
          <button className="main" disabled={busy} onClick={() => answer('已学新词')}>
            {ui('记下新词')}
          </button>
        ) : mode === 7 ? (
          <div className="row">
            {flipped ? (
              ['记得', '还不熟'].map((v) => (
                <button key={v} disabled={busy} onClick={() => answer(v)}>
                  {v}
                </button>
              ))
            ) : (
              <button className="main" disabled={busy} onClick={turn}>
                {ui('翻面')}
              </button>
            )}
          </div>
        ) : (
          !disabled && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void answer(draft)
              }}
            >
              {mode === 1 && options.length > 1 ? (
                <div className="options">
                  {options.map((text, i) => (
                    <button
                      type="button"
                      key={text}
                      aria-pressed={draft === text}
                      onClick={() => change(text)}
                    >
                      {i + 1}　{text}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  className="ink-input"
                  autoComplete="off"
                  lang="ja"
                  aria-label={ui('输入答案')}
                  value={draft}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing && e.key === 'Enter') e.preventDefault()
                  }}
                  onChange={(e) => change(e.target.value)}
                />
              )}
              {mode === 3 && w?.Step !== 'retry' && w?.Aid !== '假名提示' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    work.flush()
                    void act('aid', '假名提示')
                  }}
                >
                  {ui('显示假名提示')}
                </button>
              )}
              {mode === 3 && w?.Step !== 'retry' && w?.Aid === '假名提示' && (
                <div className="row">
                  {Array.from(new Set(Array.from(reading + 'がくし')))
                    .sort()
                    .map((c) => (
                      <button type="button" key={c} onClick={() => change(draft + c)}>
                        {c}
                      </button>
                    ))}
                  <button type="button" onClick={() => change(draft.slice(0, -1))}>
                    {ui('撤回')}
                  </button>
                </div>
              )}
              <div className="row">
                <button className="main" disabled={busy || !draft.trim()}>
                  {ui('核对答案')}
                </button>
              </div>
            </form>
          )
        )}
        {error && <p role="alert">{error}</p>}
      </section>
      <h3>{ui('六项能力')}</h3>
      <div className="cells">
        {forms.slice(1, 7).map((name, i) => (
          <div key={name}>
            {ui(name)}
            <br />
            <small>
              {ui(work.store?.state?.Practice?.['word:' + id + ':' + (i + 1)]?.Last.Result || '未评估')}
            </small>
          </div>
        ))}
      </div>
      <WordAbility word={spell} s={work.store?.state} />
    </>
  )
}
