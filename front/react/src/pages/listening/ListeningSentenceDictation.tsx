import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import type { ListeningSentence } from '@/types/listening'
import { hasDictationText, scoreSentenceDictation } from './sentenceDictation'
import styles from './ListeningPage.module.css'

export function ListeningSentenceDictation({ sentence, reference, hasMedia, children }: {
  sentence: ListeningSentence
  reference: string
  hasMedia: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const textarea = useRef<HTMLTextAreaElement>(null)
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState('')
  const [score, setScore] = useState<number | null>(null)
  const [grading, setGrading] = useState(false)
  const [gradingError, setGradingError] = useState(false)
  const available = hasMedia && hasDictationText(reference)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (grading || score !== null || !hasDictationText(answer)) return
    setGrading(true)
    setGradingError(false)
    try {
      setScore(await scoreSentenceDictation(sentence.tokens, answer))
    } catch (error) {
      console.warn('[listening] could not score dictation', error)
      setGradingError(true)
    } finally {
      setGrading(false)
    }
  }

  function retry() {
    setAnswer('')
    setScore(null)
    textarea.current?.focus()
  }

  return (
    <>
      <div className={styles.sentenceActions}>
        {children}
        {available && <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {t(open ? 'listening.dictation.collapse' : 'listening.dictation.open')}
        </button>}
      </div>
      {available && <div id={id} hidden={!open}>
        {open && <form className={styles.dictationForm} onSubmit={submit}>
          <label htmlFor={`${id}-answer`}>{t('listening.dictation.answer', { number: sentence.index + 1 })}</label>
          <textarea ref={textarea} id={`${id}-answer`} lang="ja" rows={2} value={answer} readOnly={grading || score !== null}
            autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={Math.max(500, reference.length * 4)}
            placeholder={t('listening.dictation.placeholder')} onChange={(event) => setAnswer(event.target.value)} />
          <div aria-live="polite">
            {score !== null && <div className={styles.dictationResult}>
              <strong>{t('listening.dictation.score', { score })}</strong>
              <p>{t('listening.dictation.reference')}</p>
              <p lang="ja" className={styles.japanese} data-dictionary-text>{reference}</p>
            </div>}
          </div>
          {gradingError && <p className={styles.error} role="alert">{t('listening.dictation.gradingError')}</p>}
          {score === null
            ? <Button type="submit" disabled={!hasDictationText(answer)} loading={grading}>
              {t(grading ? 'listening.dictation.grading' : 'listening.dictation.submit')}
            </Button>
            : <Button type="button" variant="secondary" onClick={retry}>{t('listening.dictation.retry')}</Button>}
        </form>}
      </div>}
    </>
  )
}
