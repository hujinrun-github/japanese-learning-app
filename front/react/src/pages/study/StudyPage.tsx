import { useInterfaceText } from '@/i18n/interfaceText'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { pending, workLabel, withBack } from './library'
import { useLibrary } from './Practice'
import { FavoriteButton } from '../favorites/FavoriteButton'
import { DictionaryButton } from '../search/ContextualSearch'
import { useTranslation } from 'react-i18next'
import { safeReturnTo } from '@/router/returnTo'
import { TodayDesk } from './Today'
import { Library } from './LibraryPage'
import { Link, useSearchParams } from 'react-router-dom'

import { Studio, Reading, Blind, Deep, type Props } from './Studio'
import { Exercise, Words } from './Exercise'
import { Course, Review, Outcomes, title } from './Plan'
import './study.css'

export function StudyPage() {
  const ui = useInterfaceText()

  const { state: s, send } = useLibrary()!
  const [params] = useSearchParams()
  const loc = useLocation(),
    navigate = useNavigate()
  const page =
    loc.pathname === '/' ? 'today' : params.get('view') || (params.has('source') ? 'source' : 'studio')
  const id = params.get('id') || params.get('source') || ''
  const [busy, setBusy] = useState(false)
  function go(view: string, key = '') {
    window.dispatchEvent(new Event('study-stop'))
    const next = new URLSearchParams({ view })
    if (key) next.set('id', key)
    if (['read', 'deep', 'item', 'retry', 'words'].includes(view))
      next.set(
        'back',
        params.get('back') || (page === 'source' ? '/study?view=review' : loc.pathname + loc.search),
      )
    navigate(view === 'today' ? '/' : '/study?' + next, { replace: page === 'source' })
  }
  function open(key: string) {
    go('item', key)
  }
  const key = page + '-' + id
  const needsOpen = !!s && (page === 'item' || page === 'retry') && s.Page !== id && !!s.Items[id]
  useEffect(() => {
    window.scrollTo(0, 0)
    if (!s) return
    if (page === 'source') {
      if (/^r[01]\d$/.test(id)) {
        const n = Number(id[1])
        void send({ Op: 'bookmark', Mark: { ...s.Books[n], Sentence: Number(id[2]) }, Book: n }).then((v) => {
          if (v) go('read', id[1])
        })
      } else if (id.startsWith('dict')) go('deep', id.slice(-2))
      else open(id)
    } else if (needsOpen) void send({ Op: 'open', ID: id })
  }, [key, !!s, needsOpen])
  if (!s) return null
  const props: Props = { s, send, go, open },
    q = s.Items[id],
    n = id === '1' ? 1 : 0
  const active = s.Current === id && (page === 'item' || page === 'retry')
  const next = async () => {
    if (busy) return
    setBusy(true)
    const view = await send({ Op: 'next' })
    setBusy(false)
    if (view) view.Current ? open(view.Current) : go('summary')
  }
  const draft = Object.values(s.Practice || {})
    .filter(pending)
    .sort((a, b) => b.Changed - a.Changed)[0]
  const saved = Object.keys(s.Drafts || {}).find((k) => s.Drafts[k]?.Answer && !s.First[k])
  function view() {
    if (!s) return null
    switch (page) {
      case 'today':
        return loc.hash === '#home-mini-reading' ? (
          <SavedSentence back={safeReturnTo(params.get('back'))} />
        ) : (
          <TodayDesk {...props} />
        )
      case 'studio':
        return <Studio {...props} />
      case 'read':
        return /^[01]$/.test(id) ? <Reading {...props} n={n} /> : <p role="alert">{ui('这篇课文不存在。')}</p>
      case 'deep':
        return /^[01][0-3]$/.test(id) ? (
          <Deep {...props} n={Number(id[0])} i={Number(id[1])} />
        ) : (
          <p role="alert">{ui('未找到这句音频。')}</p>
        )
      case 'solo':
        return <Library {...props} />
      case 'course':
      case 'examples':
        return <Course {...props} solo={page === 'examples'} />
      case 'review':
        return <Review {...props} />
      case 'stats':
      case 'summary':
        return <Outcomes {...props} summary={page === 'summary'} />
      case 'words':
        return <Words {...props} />
      case 'item':
      case 'retry':
        if (!q)
          return (
            <p role="alert">
              {ui('材料不存在。')}
              <Link to="/study?view=solo">{ui('重新选材')}</Link>
            </p>
          )
        if (needsOpen) return <p role="status">{ui('正在准备题目…')}</p>
        return q.Blind ? (
          <Blind {...props} id={id} retry={page === 'retry'} />
        ) : (
          <Exercise {...props} id={id} retry={page === 'retry'} />
        )
      case 'pending':
        if (!s.Current)
          return (
            <section>
              <h1>{draft || saved ? ui('保留草稿') : ui('没有未结束的练习')}</h1>
              {draft ? <p>{workLabel(draft, ui)}</p> : saved && <p>{title(s, saved)}</p>}
              <div className="coast-actions">
                {(draft || saved) && (
                  <Link
                    to={draft ? withBack(draft.Path, '/study?view=pending') : '/study?view=item&id=' + saved}
                  >
                    {ui('继续草稿')}
                  </Link>
                )}
                <Link to="/study?view=solo">{ui('自选材料')}</Link>
                <Link to="/">{ui('返回今日')}</Link>
              </div>
            </section>
          )
        return (
          <section>
            <h2>{ui('上一轮还没结束')}</h2>
            <p>{ui('请先继续或结束这轮。草稿和已提交的答案都会保留。')}</p>
          </section>
        )
    }
  }
  return (
    <div className="study">
      {s.Current && page !== 'today' && (
        <div className="line run">
          <span>
            {ui('进行中 ·')} {title(s, s.Current)}
          </span>
          {!active && (
            <button className="main" onClick={() => open(s.Current)}>
              {ui('继续上轮')}
            </button>
          )}
          <button
            onClick={async () => {
              if (await send({ Op: 'end' })) go('summary')
            }}
          >
            {ui('结束本轮')}
          </button>
        </div>
      )}
      <div key={key}>
        {view() ?? (
          <p role="alert">
            {ui('材料不存在。')}
            <Link to="/study?view=solo">{ui('重新选材')}</Link>
          </p>
        )}
      </div>
      {active && (s.First[id] || q?.Observe) && (
        <button className="main" disabled={busy} onClick={next}>
          {s.Queue?.length ? ui('下一题') : ui('完成本组')}
        </button>
      )}
    </div>
  )
}

function SavedSentence({ back }: { back: string }) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(false)
  const text = 'この本はとてもおもしろくて、一日で全部読み終えました。'
  return (
    <section className="coast-block" id="home-mini-reading">
      <Link to={back}>{back === '/' ? t('coast.today') : t('nav.favorites')}</Link>
      <h1>{t('home.readingDrill')}</h1>
      <h2 lang="ja" data-dictionary-text>
        この
        <ruby>
          本<rt>ほん</rt>
        </ruby>
        はとてもおもしろくて、
        <ruby>
          一日<rt>いちにち</rt>
        </ruby>
        で
        <ruby>
          全部<rt>ぜんぶ</rt>
        </ruby>
        <ruby>
          読み<rt>よみ</rt>
        </ruby>
        <ruby>
          終えました<rt>おえました</rt>
        </ruby>
        。
      </h2>
      <p>{t('home.readingTranslation')}</p>
      <div className="coast-actions">
        <DictionaryButton text={text} />
        <FavoriteButton target={{ kind: 'reading_sentence', key: 'home-mini-reading' }} />
        <button aria-expanded={shown} onClick={() => setShown(!shown)}>
          {t(shown ? 'home.hideAnalysis' : 'home.showAnalysis')}
        </button>
        <Link to={'/notes/new?' + new URLSearchParams({ source: '/#home-mini-reading', excerpt: text })}>
          {t('home.addToNotes')}
        </Link>
      </div>
      {shown && (
        <div>
          <p>
            <b lang="ja">おもしろくて</b> {t('home.interesting')}
          </p>
          <p>
            <b lang="ja">一日で</b> {t('home.inOneDay')}
          </p>
          <p>
            <b lang="ja">読み終えました</b> {t('home.finishedReading')}
          </p>
        </div>
      )}
    </section>
  )
}
