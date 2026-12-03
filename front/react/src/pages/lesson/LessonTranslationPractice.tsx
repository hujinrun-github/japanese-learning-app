import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { apiFetch } from '@/api/client'
import { translationAssessmentDetailKeys } from '@/util/translationAssessment'
import { useAuth } from '@/contexts/AuthContext'
import { Spinner } from '@/components/ui/Spinner'
import type { IndexedSentence } from './lessonSelection'
import {
  getLessonTranslationState,
  syncLegacyLessonTranslations,
  type LessonTranslationProgress,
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
  const navigate = useNavigate()
  const { state } = useLocation()
  const listSearch = typeof state?.lessonListSearch === 'string' ? state.lessonListSearch : ''
  const userId = user?.id
  const inputId = useId()
  const titleId = useId()
  const [progress, setProgress] = useState<LessonTranslationProgress>()
  const [currentPosition, setPosition] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [drafts, setDrafts] = useState<Partial<Record<number, string>>>({})
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)
  const questions = useMemo(() => {
    const indexes = new Set(progress?.sentence_indexes)
    return sentences.filter(sentence => indexes.has(sentence.index))
  }, [progress?.sentence_indexes, sentences])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      if (userId !== undefined) await syncLegacyLessonTranslations(userId, controller.signal)
      if (controller.signal.aborted) return
      const saved = await apiFetch<LessonTranslationProgress>(
        'GET', `/api/v1/lessons/${lessonId}/translation-progress`, undefined, controller.signal,
      )
      if (controller.signal.aborted) return
      const eligible = new Set(saved.sentence_indexes)
      const indexes = sentences.filter(sentence => eligible.has(sentence.index)).map(sentence => sentence.index)
      const { firstUnanswered } = getLessonTranslationState(indexes, saved.submissions)
      setPosition(firstUnanswered >= 0 ? firstUnanswered : Math.max(0, indexes.length - 1))
      setProgress(saved)
    }
    load().catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
    return () => controller.abort()
  }, [lessonId, retry, sentences, userId])

  if (!progress) {
    return (
      <section className={styles.practice}>
        {loadFailed ? (
          <p role="alert">{t('lesson.translation.loadFailed')}{' '}
            <button type="button" className={styles.retry} onClick={() => {
              setLoadFailed(false)
              setRetry(value => value + 1)
            }}>{t('lesson.annotations.retry')}</button>
          </p>
        ) : <Spinner />}
      </section>
    )
  }
  const position = Math.min(currentPosition, questions.length - 1)
  const sentence = questions[position]
  if (!sentence) return <p className={styles.practice}>{t('lesson.translation.empty')}</p>
  const { answered, firstUnanswered } = getLessonTranslationState(questions.map(sentence => sentence.index), progress.submissions)
  const draft = drafts[sentence.index]
  const submission = progress.submissions.find(item => item.sentence_index === sentence.index)
  const answer = draft ?? submission?.answer ?? ''
  const result = draft === undefined ? submission : undefined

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
      setProgress(current => current && ({
        ...current,
        submissions: [...current.submissions.filter(item => item.sentence_index !== sentence.index),
          { ...graded, sentence_index: sentence.index, answer }],
      }))
      setDrafts(items => ({ ...items, [sentence.index]: undefined }))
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
        <h2 id={titleId}>{t('lesson.translation.sentence', { current: position + 1, total: questions.length })}</h2>
        <span role="status">
          {answered === questions.length
            ? t('lesson.translation.finished')
            : t('lesson.translation.progress', { answered, total: questions.length })}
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
            <p>{t(translationAssessmentDetailKeys(result.assessment))}</p>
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
        {position < questions.length - 1 && (
          <button type="button" disabled={submitting} onClick={() => move(position + 1)}>
            {t('lesson.translation.next')}
          </button>
        )}
        {position === questions.length - 1 && firstUnanswered >= 0 && (
          <button type="button" disabled={submitting || firstUnanswered === position} onClick={() => move(firstUnanswered)}>
            {t('lesson.translation.continueUnanswered')}
          </button>
        )}
        {firstUnanswered < 0 && (
          <button type="button" className={styles.finish} disabled={submitting || !result}
            onClick={() => navigate({ pathname: '/lesson', search: listSearch })}>
            {t('lesson.translation.finish')}
          </button>
        )}
      </nav>
    </section>
  )
}
