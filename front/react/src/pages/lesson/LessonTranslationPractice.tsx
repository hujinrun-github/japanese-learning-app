import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { useAuth } from '@/contexts/AuthContext'
import type { IndexedSentence } from './lessonSelection'
import {
  countLessonTranslationSubmissions,
  lessonSentenceSource,
  loadLessonTranslationSubmissions,
  saveLessonTranslationSubmissions,
  type SentenceTranslationResult,
} from './lessonTranslationProgress'
import styles from './LessonTranslationPractice.module.css'

export function LessonTranslationPractice({ lessonId, sentences, renderPrompt }: {
  lessonId: number
  sentences: IndexedSentence[]
  renderPrompt: (sentence: IndexedSentence) => ReactNode
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  const inputId = useId()
  const titleId = useId()
  const [submissions, setSubmissions] = useState(() => userId === undefined
    ? {} : loadLessonTranslationSubmissions(localStorage, userId, lessonId, sentences))
  const [currentPosition, setPosition] = useState(() =>
    Math.max(0, sentences.findIndex(sentence => !submissions[sentence.index])),
  )
  const [drafts, setDrafts] = useState<Partial<Record<number, string>>>({})
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)
  const answered = useMemo(() => countLessonTranslationSubmissions(sentences, submissions), [sentences, submissions])
  const position = Math.min(currentPosition, sentences.length - 1)
  const sentence = sentences[position]
  if (!sentence) return null
  const draft = drafts[sentence.index]
  const submission = submissions[sentence.index]
  const answer = draft ?? submission?.answer ?? ''
  const result = draft === undefined ? submission?.result : undefined

  function editAnswer(value: string) {
    setFailed(false)
    setDrafts(items => ({ ...items, [sentence.index]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!answer.trim() || result || submitting) return
    setFailed(false)
    setSubmitting(true)
    try {
      const graded = await apiFetch<SentenceTranslationResult>(
        'POST', `/api/v1/lessons/${lessonId}/sentences/${sentence.index}/translation`,
        { user_translation: answer.trim() },
      )
      const saved = userId === undefined ? {} : loadLessonTranslationSubmissions(localStorage, userId, lessonId, sentences)
      const next = {
        ...submissions, ...saved,
        [sentence.index]: { source: lessonSentenceSource(sentence), answer, result: graded },
      }
      setSubmissions(next)
      setDrafts(items => ({ ...items, [sentence.index]: undefined }))
      if (userId !== undefined) saveLessonTranslationSubmissions(localStorage, userId, lessonId, sentences, next)
    } catch {
      setFailed(true)
    } finally {
      setSubmitting(false)
    }
  }

  function move(position: number) {
    setFailed(false)
    setPosition(position)
  }

  return (
    <section className={styles.practice} aria-labelledby={titleId}>
      <div className={styles.header}>
        <h2 id={titleId}>{t('lesson.translation.sentence', { current: position + 1, total: sentences.length })}</h2>
        <span role="status">
          {answered === sentences.length
            ? t('lesson.translation.finished')
            : t('lesson.translation.progress', { answered, total: sentences.length })}
        </span>
      </div>
      <p className={styles.direction}>{t('lesson.translation.direction')}</p>
      <p className={styles.prompt} lang="ja">{renderPrompt(sentence)}</p>
      <form className={styles.form} onSubmit={submit}>
        {result ? (
          <>
            <p className={styles.answerLabel}>{t('translation.yourAnswer')}</p>
            <p className={styles.submittedAnswer} lang="zh-Hans">{answer}</p>
          </>
        ) : (
          <>
            <label htmlFor={inputId}>{t('translation.yourAnswer')}</label>
            <textarea
              id={inputId}
              lang="zh-Hans"
              value={answer}
              onChange={event => editAnswer(event.target.value)}
              maxLength={2000}
              rows={3}
              readOnly={submitting}
            />
          </>
        )}
        {failed && <p className={styles.error} role="alert">{t('lesson.translation.submitFailed')}</p>}
        {result ? (
          <div className={styles.result} data-result={result.assessment.result} role="status">
            {result.score !== null && <strong>{t('lesson.translation.score', { score: result.score })}</strong>}
            <p><b>{t(`translation.assessment.${result.assessment.result}.title`)}</b></p>
            <p>{t(`translation.assessment.${result.assessment.result}.detail`)}</p>
            {result.reference_translation && (
              <div className={styles.reference}>
                <h3>{t('lesson.translation.reference')}</h3>
                <p lang="zh-Hans">{result.reference_translation}</p>
              </div>
            )}
          </div>
        ) : (
          <button type="submit" className={styles.submit} disabled={submitting || !answer.trim()}>
            {t(submitting ? 'lesson.translation.submitting' : 'lesson.translation.submit')}
          </button>
        )}
      </form>
      <nav className={styles.navigation} aria-label={t('lesson.translation.navigation')}>
        <button type="button" disabled={submitting || position === 0} onClick={() => move(position - 1)}>
          {t('lesson.translation.previous')}
        </button>
        {result && (
          <button type="button" onClick={() => editAnswer(answer)}>{t('lesson.translation.revise')}</button>
        )}
        <button type="button" disabled={submitting || position === sentences.length - 1} onClick={() => move(position + 1)}>
          {t('lesson.translation.next')}
        </button>
      </nav>
    </section>
  )
}
