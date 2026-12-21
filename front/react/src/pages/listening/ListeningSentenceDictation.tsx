import {useInterfaceText} from '@/i18n/interfaceText'
import { Recall, useWork } from '../study/Practice'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import type { ListeningSentence } from '@/types/listening'
import { hasDictationText, scoreSentenceDictation } from './sentenceDictation'
import styles from './ListeningPage.module.css'

export function ListeningSentenceDictation({
  sentence,
  reference,
  hasMedia,
  materialID,
  heard,
  aided,
  slowed,
  children,
}: {
  sentence: ListeningSentence
  reference: string
  hasMedia: boolean
  materialID: number
  heard: boolean
  aided: boolean
  slowed: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const ui=useInterfaceText()
  const id = useId()
  const textarea = useRef<HTMLTextAreaElement>(null)
  const work = useWork('listening:' + materialID + ':' + sentence.index)
  const [open, setOpen] = useState(!!work.w?.Step)
  const answer = work.draft,
    setAnswer = work.change
  const [chunks,setChunks]=useState(false)
  const parts=sentence.tokens.map(t=>t.surface).filter(Boolean)
  useEffect(() => {
    if ((aided||slowed) && !work.done && !work.w?.Aid) {
      work.flush()
      void work.act('aid', aided?'查看原文':'慢听')
    }
  }, [aided,slowed])
  async function showChunks(){
    if(chunks){setChunks(false);textarea.current?.focus();return}
    work.flush()
    if(work.w?.Aid||await work.act('aid','语块提示'))setChunks(true)
  }
  const [score, setScore] = useState<number | null>(null)
  const [grading, setGrading] = useState(false)
  const [gradingError, setGradingError] = useState(false)
  const available = hasMedia && hasDictationText(reference)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!heard || !available || grading || score !== null || !hasDictationText(answer)) return
    setGrading(true)
    setGradingError(false)
    try {
      const grade = await scoreSentenceDictation(sentence.tokens, answer)
      if (work.store && (!(await work.act('heard')) || !(await work.act('answer', answer)))) return
      setScore(grade)
    } catch (error) {
      console.warn('[listening] could not score dictation', error)
      setGradingError(true)
    } finally {
      setGrading(false)
    }
  }

  function retry() {
    setChunks(false)
    if (work.store) void work.act('retry')
    else setAnswer('')
    setScore(null)
    textarea.current?.focus()
  }

  return (
    <>
      <div className={styles.sentenceActions}>
        {children}
        {available && (
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            {t(open ? 'listening.dictation.collapse' : 'listening.dictation.open')}
          </button>
        )}
      </div>
      {available && (
        <div id={id} hidden={!open}>
          {work.done && (
            <>
              <p>{score !== null && t('listening.dictation.score', { score })}</p>
              <Recall w={work.w} again={retry} />
            </>
          )}
          {open && !work.done && (
            <form className={styles.dictationForm} onSubmit={submit}>
              <label htmlFor={`${id}-answer`}>
                {t('listening.dictation.answer', { number: sentence.index + 1 })}
              </label>
              {work.w?.Aid&&<p>{ui('辅助 ·')} {ui(work.w.Aid)}</p>}
              {parts.length>1&&<div className="coast-actions">
                <button type="button" disabled={work.busy} onClick={showChunks}>{chunks?ui('键盘听写'):ui('词块拼句')}</button>
                {chunks&&<>
                  {[...parts].reverse().map((part,i)=><button lang="ja" type="button" key={i} onClick={()=>setAnswer(answer+part)}>{part}</button>)}
                  <button type="button" onClick={()=>setAnswer('')}>{ui('清空')}</button>
                </>}
              </div>}
              <textarea
                ref={textarea}
                id={`${id}-answer`}
                lang="ja"
                rows={2}
                value={answer}
                readOnly={grading || score !== null}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={Math.max(500, reference.length * 4)}
                placeholder={t('listening.dictation.placeholder')}
                onChange={(event) => setAnswer(event.target.value)}
              />
              <div aria-live="polite">
                {score !== null && (
                  <div className={styles.dictationResult}>
                    <strong>{t('listening.dictation.score', { score })}</strong>
                    <p>{t('listening.dictation.reference')}</p>
                    <p lang="ja" className={styles.japanese} data-dictionary-text>
                      {reference}
                    </p>
                  </div>
                )}
              </div>
              {!heard && <p>{ui('请先完整听完这一句。')}</p>}
              {gradingError && (
                <p className={styles.error} role="alert">
                  {t('listening.dictation.gradingError')}
                </p>
              )}
              {score === null ? (
                <Button type="submit" disabled={!heard || !hasDictationText(answer)} loading={grading}>
                  {t(grading ? 'listening.dictation.grading' : 'listening.dictation.submit')}
                </Button>
              ) : (
                <Button type="button" variant="secondary" onClick={retry}>
                  {t('listening.dictation.retry')}
                </Button>
              )}
            </form>
          )}
        </div>
      )}
    </>
  )
}
