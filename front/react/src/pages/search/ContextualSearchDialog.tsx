import { StudySupplement, StudyExampleRows, useStudySupplement } from '@/components/studycontent/StudySupplement'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link,useLocation } from 'react-router-dom'
import {grammarIntent,recordGrammarExposure} from '../grammar/intent'
import {useLibrary} from '../study/Practice'
import {useInterfaceText} from '@/i18n/interfaceText'
import {safeReturnTo} from '@/router/returnTo'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import type { GrammarPoint, Word } from '@/types/api'
import { tokenizeJapanese } from '@/util/furigana'
import type { ContextualSearchTarget } from './ContextualSearch'
import { dictionaryTerms, getDictionarySelection, validSearchKeyword } from './contextQuery'
import { InstantTranslation, SearchModeSwitch, type SearchMode } from './InstantTranslation'
import { useFloatingSearchPosition } from './floatingSearchPosition'
import { SearchResults, searchFilters, type SearchEntry, type SearchFilter } from './SearchResults'
import { useLookup } from './useLookup'
import { WordEntry } from './WordEntryPage'
import styles from './ContextualSearch.module.css'
import searchStyles from './SearchPage.module.css'

export default function ContextualSearchDialog({ target, onClose }: { target: ContextualSearchTarget; onClose: () => void }) {
  const { t } = useTranslation()
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { onKeyDown, ...dragHandlers } = useFloatingSearchPosition(dialog)
  const [input, setInput] = useState(target.keyword ?? '')
  const [query, setQuery] = useState(target.keyword ?? '')
  const [filter, setFilter] = useState<SearchFilter>('all')
  const [entry, setEntry] = useState<SearchEntry | null>(target.entry ?? null)
  const [mode, setMode] = useState<SearchMode>('dictionary')
  const [translationSeed, setTranslationSeed] = useState<string | null>(null)
  const invalid = !!input.trim() && !validSearchKeyword(input.trim())
  const globalLookup = !target.source && !target.keyword && !target.entry
  const loc=useLocation()
  const fullSearchParams = new URLSearchParams()
  if(!loc.pathname.startsWith('/search'))fullSearchParams.set('back',safeReturnTo(loc.pathname+loc.search+loc.hash))
  if (query) fullSearchParams.set('q', query)
  if (filter !== 'all') fullSearchParams.set('type', filter)
  if (mode === 'translate') fullSearchParams.set('mode', 'translate')

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.show()
    if (globalLookup) inputRef.current?.focus()
    else close.current?.focus()
  }, [target, globalLookup])

  useEffect(() => {
    setInput(target.keyword ?? '')
    setQuery(target.keyword ?? '')
    setFilter('all')
    setEntry(target.entry ?? null)
    setMode('dictionary')
  }, [target])

  function changeMode(next: SearchMode) {
    if (next === 'translate' && translationSeed === null) {
      setTranslationSeed(target.source || input.trim())
    }
    setMode(next)
  }

  function search(keyword: string) {
    setInput(keyword)
    setQuery(keyword)
    setFilter('all')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!invalid) search(input.trim())
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={title}
      onCancel={(event) => event.preventDefault()}>
      <div className={styles.panel}>
        <header className={styles.heading}>
          <div className={styles.dragArea} {...dragHandlers}>
            <button type="button" className={styles.dragHandle} aria-label={t('search.moveWindow')}
              title={t('search.moveWindow')} aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
              onKeyDown={onKeyDown}>
              <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                <circle cx="5" cy="3" r="1.4" /><circle cx="11" cy="3" r="1.4" />
                <circle cx="5" cy="8" r="1.4" /><circle cx="11" cy="8" r="1.4" />
                <circle cx="5" cy="13" r="1.4" /><circle cx="11" cy="13" r="1.4" />
              </svg>
            </button>
            <h2 id={title}>{t(globalLookup ? 'search.title' : 'search.inContext')}</h2>
          </div>
          {(
            <Link onClick={onClose} className={styles.fullSearch} to={{ pathname: '/search', search: fullSearchParams.toString() }}>
              {t('search.openFullPage')}
            </Link>
          )}
          <button className={styles.close} ref={close} type="button" aria-label={t('search.close')}
            onClick={() => {
              dialog.current?.close()
              onClose()
            }}>×</button>
        </header>
        <div className={styles.body}>
          {entry === null && <SearchModeSwitch mode={mode} onChange={changeMode} />}
          {translationSeed !== null && (
            <div hidden={entry !== null || mode !== 'translate'}>
              <InstantTranslation initialText={translationSeed} />
            </div>
          )}
          <div hidden={entry !== null || mode !== 'dictionary'}>
            {target.source && <SourceTerms source={target.source} keyword={query} onSelect={search} />}
            <form className={searchStyles.form} role="search" onSubmit={submit}>
              <input ref={inputRef} type="search" value={input} onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !event.nativeEvent.isComposing) event.preventDefault()
                }}
                placeholder={t('search.placeholder')} aria-label={t('search.placeholder')} aria-invalid={invalid}
                spellCheck={false} autoComplete="off" />
              <button type="submit" className={searchStyles.submit} disabled={invalid}>{t('search.submit')}</button>
            </form>
            {invalid && <p role="alert">{t('search.tooLong')}</p>}
            {query && (
              <>
                <div className={searchStyles.filters} role="group" aria-label={t('search.filters')}>
                  {searchFilters.map((item) => (
                    <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>
                      {t(`search.${item}`)}
                    </button>
                  ))}
                </div>
                <SearchResults key={query} query={query} filter={filter} onFilter={setFilter}
                  onOpenEntry={(next) => { setEntry(next); close.current?.focus() }} />
              </>
            )}
          </div>
          {entry && (
            <>
              <button type="button" className={searchStyles.back}
                onClick={() => { setEntry(null); close.current?.focus() }}>← {t(query ? 'search.back' : 'search.backToSearch')}</button>
              {entry.type === 'words' ? <WordPreview id={entry.id} /> : <GrammarPreview id={entry.id} />}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}

function SourceTerms({ source, keyword, onSelect }: { source: string; keyword: string; onSelect: (term: string) => void }) {
  const { t } = useTranslation()
  const [terms, setTerms] = useState<ReturnType<typeof dictionaryTerms> | null>(null)
  const [selection, setSelection] = useState('')

  useEffect(() => {
    function update() { setSelection(getDictionarySelection(window.getSelection())) }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [])

  useEffect(() => {
    let active = true
    tokenizeJapanese(source).then((tokens) => {
      if (active) setTerms(dictionaryTerms(tokens.map((token) => ({ surface: token.surface_form, base: token.basic_form }))))
    }).catch((error: unknown) => {
      if (!active) return
      console.warn('[dictionary] could not split study text', error)
      setTerms([])
    })
    return () => { active = false }
  }, [source])

  return (
    <div className={styles.source}>
      <p lang="ja" data-dictionary-text>{source}</p>
      {selection && (
        <button type="button" className={styles.trigger} onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            onSelect(selection)
            window.getSelection()?.removeAllRanges()
          }}>{t('search.findSelection')}</button>
      )}
      {!terms && <small role="status">{t('common.loading')}</small>}
      {!!terms?.length && (
        <div className={styles.terms} role="group" aria-label={t('search.pickTerm')}>
          {terms.map(({ surface, keyword: term }) => (
            <button key={surface} type="button" lang="ja" aria-pressed={keyword === term}
              onClick={() => onSelect(term)}>{surface}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function WordPreview({ id }: { id: number }) {
  const { result, retry } = useLookup<Word>(`/api/v1/words/${id}`)
  return result.status === 'ready' ? <WordEntry word={result.data} contextualLookup={false} />
    : <PreviewStatus status={result.status} retry={retry} />
}

function GrammarPreview({ id }: { id: number }) {
  const { t } = useTranslation()
  const supplement = useStudySupplement('grammar', id)
  const store=useLibrary()
  const ui=useInterfaceText()
  const [revealed,setRevealed]=useState<number>()
  const [waiting,setWaiting]=useState(false)
  const { result, retry } = useLookup<GrammarPoint>(`/api/v1/grammar/${id}`)
  if (result.status !== 'ready') return <PreviewStatus status={result.status} retry={retry} />
  const point = result.data
  if(point.quiz_questions?.length&&revealed!==point.id)return <article className={searchStyles.entry}>
    <h3>{ui(grammarIntent(point))}</h3>
    <p>{ui('先独立补全句子，再换到下一个语境。查看例句会记录为辅助。')}</p>
    <button type="button" disabled={waiting} onClick={async()=>{
      setWaiting(true)
      try{if(await recordGrammarExposure(point,store))setRevealed(point.id)}
      finally{setWaiting(false)}
    }}>{ui('查看接续、用法与例句')}</button>
  </article>
  return (
    <article className={searchStyles.entry}>
      <header className={searchStyles.entryHead}>
        <h3 lang="ja">{point.name}</h3><Badge level={point.jlpt_level} />
      </header>
      <p>{point.meaning}</p>
      {point.conjunction_rule && <p><strong>{t('grammar.detail.conjunction')}</strong> {point.conjunction_rule}</p>}
      {point.usage_note && <p>{point.usage_note}</p>}
      <StudySupplement detail={supplement} existing={[point.meaning,point.name,point.conjunction_rule,point.usage_note]} links={false} examples={false} />
      {(Boolean(point.examples?.length) || Boolean(supplement?.examples?.length)) && (
        <section className={searchStyles.examples}>
          <h3>{t('search.examples')}</h3>
          <ol>{point.examples?.map((example, index) => (
            <li key={example.id ?? index}><div><p lang="ja">{example.japanese}</p><p>{example.chinese}</p>
              {example.id && supplement?.translations?.[example.id]?.map(text => <p key={text}>{text}</p>)}
            </div></li>
          ))}<StudyExampleRows detail={supplement} /></ol>
        </section>
      )}
    </article>
  )
}

function PreviewStatus({ status, retry }: { status: 'loading' | 'error'; retry: () => void }) {
  const { t } = useTranslation()
  if (status === 'loading') return <p role="status">{t('common.loading')}</p>
  return <div role="alert"><p>{t('search.entryUnavailable')}</p><button type="button" onClick={retry}>{t('search.retry')}</button></div>
}
