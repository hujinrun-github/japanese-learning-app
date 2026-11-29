import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { APIError, apiFetch } from '@/api/client'
import searchStyles from './SearchPage.module.css'
import styles from './InstantTranslation.module.css'

const directions = ['auto', 'ja_to_zh', 'zh_to_ja'] as const
const textLimit = 2000
type Direction = typeof directions[number]
type Result = { translation: string; target_language: 'zh' | 'ja' }
export type SearchMode = 'dictionary' | 'translate'

export function SearchModeSwitch({ mode, onChange }: { mode: SearchMode; onChange: (mode: SearchMode) => void }) {
  const { t } = useTranslation()
  return (
    <div className={`${searchStyles.filters} ${styles.mode}`} role="group" aria-label={t('search.instant.modes')}>
      <button type="button" aria-pressed={mode === 'dictionary'} onClick={() => onChange('dictionary')}>{t('search.inContext')}</button>
      <button type="button" aria-pressed={mode === 'translate'} onClick={() => onChange('translate')}>{t('search.instant.title')}</button>
    </div>
  )
}

export function InstantTranslation({ initialText }: { initialText: string }) {
  const { t } = useTranslation()
  const notice = useId()
  const request = useRef<AbortController | null>(null)
  const [text, setText] = useState(initialText)
  const [direction, setDirection] = useState<Direction>('auto')
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const trimmed = text.trim()
  const length = Array.from(trimmed).length
  const tooLong = length > textLimit

  useEffect(() => () => request.current?.abort(), [])

  function resetResult() {
    request.current?.abort()
    request.current = null
    setPending(false)
    setResult(null)
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!trimmed || tooLong || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError('')
    setResult(null)
    try {
      const output = await apiFetch<Result>('POST', '/api/v1/translation/instant', { text: trimmed, direction }, controller.signal)
      if (!controller.signal.aborted) setResult(output)
    } catch (reason) {
      if (controller.signal.aborted) return
      const code = reason instanceof APIError ? reason.code : ''
      setError(code === 'ERR_TRANSLATION_DISABLED' ? 'disabled'
        : code === 'ERR_TRANSLATION_TIMEOUT' ? 'timeout'
        : code === 'ERR_TRANSLATION_LANGUAGE' ? 'language'
        : code === 'ERR_TRANSLATION_BUSY' ? 'busy' : 'failed')
    } finally {
      if (request.current === controller) {
        request.current = null
        setPending(false)
      }
    }
  }

  return (
    <div className={styles.translation}>
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        <label className={styles.label}>
          {t('search.instant.direction')}
          <select value={direction} onChange={(event) => { setDirection(event.target.value as Direction); resetResult() }}>
            {directions.map((item) => <option key={item} value={item}>{t(`search.instant.${item}`)}</option>)}
          </select>
        </label>
        <label className={styles.label}>
          {t('search.instant.source')}
          <textarea value={text} rows={3} aria-describedby={notice} aria-invalid={tooLong}
            lang={direction === 'auto' ? undefined : direction === 'ja_to_zh' ? 'ja' : 'zh-Hans'}
            placeholder={t('search.instant.placeholder')} spellCheck={false}
            onChange={(event) => { setText(event.target.value); resetResult() }} />
        </label>
        <div className={styles.actions}>
          <button className={searchStyles.submit} type="submit" disabled={pending || !trimmed || tooLong}>
            {t('search.instant.submit')}
          </button>
          <span className={tooLong ? styles.error : styles.hint}>{length} / {textLimit}</span>
        </div>
      </form>
      {tooLong && <p className={styles.error} role="alert">{t('search.instant.tooLong')}</p>}
      {error && <p className={styles.error} role="alert">{t(`search.instant.${error}`)}</p>}
      <div aria-live="polite" aria-atomic="true">
        {pending && <p className={styles.hint}>{t('search.instant.translating')}</p>}
        {result && (
          <section className={styles.result}>
            <h3>{t(result.target_language === 'ja' ? 'search.instant.outputJa' : 'search.instant.outputZh')}</h3>
            <p lang={result.target_language === 'zh' ? 'zh-Hans' : 'ja'}>{result.translation}</p>
          </section>
        )}
      </div>
      <p className={styles.hint} id={notice}>{t('search.instant.privacy')}</p>
    </div>
  )
}
