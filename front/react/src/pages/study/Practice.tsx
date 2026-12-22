import { useInterfaceText } from '@/i18n/interfaceText'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useStudy } from './useStudy'
import { pending, withBack, workLabel, type Work } from './library'
import { when, type Study } from './model'

const Context = createContext<ReturnType<typeof useStudy> | null>(null)
export function PracticeProvider({ children }: { children: ReactNode }) {
  const ui = useInterfaceText()

  const { pathname, search } = useLocation()
  const params = new URLSearchParams(search)
  const level = params.get('level') || 'all'
  const at = params.get('at')
  const review = pathname === '/words/review' && !params.has('word_id') &&
    params.get('queue') !== 'new' && /^(all|N[1-5])$/.test(level) &&
    (at === null || /^[1-9]\d*$/.test(at))
  const store = useStudy(review ? level : undefined, at)
  const { state, notice, retry } = store
  return (
    <Context.Provider value={store}>
      {notice && (
        <div className="coast-alert" role="alert">
          {notice} {ui('· 已保留当前目标。')}
          <button onClick={retry}>{ui('重试同步')}</button>
        </div>
      )}
      {review || state || typeof window === 'undefined'
        ? children
        : !notice && <p role="status">{ui('正在读取学习记录…')}</p>}
    </Context.Provider>
  )
}
export function useLibrary() {
  return useContext(Context)
}
export function useWork(id: string) {
  const store = useLibrary()
  const { pathname, search, hash } = useLocation()
  const page = pathname + search + hash
  const w = store?.state?.Practice?.[id]
  const [busy, setBusy] = useState(false)
  const timer = useRef<number>()
  const lock = useRef(false)
  const save = (Mode: string, Text = '') => store?.send({ Op: 'practice', Mode, ID: id, Text, Page: page })
  const [local, setLocal] = useState<{ id: string; value: string }>()
  let account: number | undefined
  try {
    account = JSON.parse(localStorage.getItem('user') || 'null')?.id
  } catch {
    /* server-only drafts */
  }
  const key = 'coast.draft.' + account + '.' + id
  function buffered() {
    try {
      const value = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (account && value && value.changed === (w?.Changed ?? 0) && w?.Step !== 'done') return value.text
    } catch {
      /* storage may be disabled */
    }
  }
  const draft = local?.id === id ? local.value : (buffered() ?? w?.Draft ?? '')
  const queued = useRef<() => void>()
  function flush() {
    window.clearTimeout(timer.current)
    queued.current?.()
    queued.current = undefined
  }
  // Reload may interrupt the debounce. Only replay a buffer that still
  // matches this user's server revision, never a stale tab's copy.
  useEffect(() => {
    const text = buffered()
    if (id && typeof text === 'string' && text !== (w?.Draft ?? '')) {
      change(text)
      flush()
    }
    return () => flush()
  }, [key])
  function change(value: string) {
    setLocal({ id, value })
    window.clearTimeout(timer.current)
    try {
      if (account) sessionStorage.setItem(key, JSON.stringify({ text: value, changed: w?.Changed ?? 0 }))
    } catch {
      /* continue with server persistence */
    }
    queued.current = () =>
      void save('draft', value)?.then((result) => {
        try {
          if (result && buffered() === value) sessionStorage.removeItem(key)
        } catch {
          /* already stored on server */
        }
      })
    timer.current = window.setTimeout(flush, 400)
  }
  async function act(mode: string, text = '') {
    if (!store || !id || lock.current) return
    lock.current = true
    window.clearTimeout(timer.current)
    queued.current = undefined
    setBusy(true)
    try {
      const result = await save(mode, text)
      if (result && !['aid', 'heard', 'seen'].includes(mode)) {
        try {
          sessionStorage.removeItem(key)
        } catch {
          /* storage may be disabled */
        }
        setLocal(undefined)
      }
      return result?.Practice?.[id]
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { w, draft, change, busy, act, flush, store, done: w?.Step === 'done' }
}

export function Recall({ w, again, children }: { w?: Work; again?: () => void; children?: ReactNode }) {
  const ui = useInterfaceText()

  if (!w?.First.First) return null
  return (
    <section className="coast-feedback" aria-live="polite">
      <strong>
        {w.First.Day} {ui('首答 ·')} {ui(w.First.Result)}
      </strong>
      {!w.First.Formal && w.Aid === '写前提示' && <p>{ui('已使用写前提示')}</p>}
      {w.First.Aids?.length > 0 && (
        <p>
          {ui('辅助 ·')} {w.First.Aids.map(ui).join('、')}
        </p>
      )}
      <p lang="ja">{w.First.Answer}</p>
      {w.Original && (
        <details>
          <summary>{ui('查看初稿')}</summary>
          <p lang="ja">{w.Original}</p>
        </details>
      )}
      {w.Last.Correction && (
        <p>
          {ui('对照原题 ·')} <b lang="ja">{w.Last.Correction}</b>
        </p>
      )}
      {!w.Last.First && (
        <p>
          {ui('本次 ·')} {ui(w.Last.Result)}　{w.Last.Answer}
        </p>
      )}
      {children}
      <p>
        {w.Due} {ui('再练 · 原题订正保留首答')}
      </p>
      <div className="coast-actions">
        {again && <button onClick={again}>{ui('遮答重做')}</button>}
        <Link to="/study?view=review">{ui('回顾')}</Link>
        <Link to="/study?view=stats">{ui('成果')}</Link>
      </div>
    </section>
  )
}
export function LibraryReview({ s, filter = '' }: { s: Study; filter?: string }) {
  const ui = useInterfaceText()

  const location = globalThis.location ?? { pathname: '/study', search: '?view=review' }
  const entries = Object.values(s.Practice || {}).filter(
    (w) => workLabel(w, ui).includes(filter) && (w.Read || pending(w) || w.Due),
  )
  entries.sort(
    (a, b) => Number(pending(b)) - Number(pending(a)) || a.Due.localeCompare(b.Due) || b.Changed - a.Changed,
  )
  if (!entries.length) return null
  return (
    <section>
      <h2>{ui('我的材料')}</h2>
      {entries.map((w) => (
        <div className="line" key={w.ID}>
          <div>
            <b>{workLabel(w, ui)}</b>
            <p>
              {w.Read && ui('已读') + '　'}
              {w.First.Aids?.length > 0 && ui('辅助 ·') + ' ' + w.First.Aids.map(ui).join('、') + '　'}
              {w.First.First && ui('首答') + ' ' + ui(w.First.Result)}
              {!w.Last.First && w.Last.Result && ' · ' + ui(w.Last.Result)}
              {w.Due && '　' + ui(when(w.Due, s.Day)) + ' ' + ui('复习')}
              {w.First.Formal && !w.First.Correct && ' · ' + ui('待新题核验')}
            </p>
          </div>
          <Link to={withBack(w.Path, location.pathname + location.search)}>
            {pending(w) ? ui('继续练习') : ui('回到原题')}
          </Link>
        </div>
      ))}
    </section>
  )
}
