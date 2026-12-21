import { useInterfaceText } from '@/i18n/interfaceText'
import { Recall, useWork } from '../study/Practice'
import { useSearchParams } from 'react-router-dom'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { DailyPracticeProgress } from '@/components/ui/DailyPracticeProgress'
import { useDailyPracticeProgress } from '@/hooks/useDailyPracticeProgress'
import { PracticeKnowledgeLinks, RemotePracticeKnowledgeLinks } from '@/pages/search/PracticeKnowledgeLinks'
import { useLookup } from '@/pages/search/useLookup'
import type { WritingQuestion, WritingRecord } from '@/types/api'
import styles from './WritingQueuePage.module.css'

export function WritingQuestionsPage() {
  const ui = useInterfaceText()

  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const target = params.get('question_id')
  const [initial, setInitial] = useState(target)
  const { result: queue, retry } = useLookup<WritingQuestion[]>(
    '/api/v1/writing/queue' + (initial !== null ? '?question_id=' + encodeURIComponent(initial) : ''),
  )
  const { progress, refreshProgress } = useDailyPracticeProgress('writing')
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [feedback, setFeedback] = useState<WritingRecord | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const question =
    queue.status === 'ready'
      ? target !== null
        ? queue.data.find((q) => String(q.id) === target)
        : queue.data[index]
      : undefined
  // Pin the displayed prompt, including the first randomly selected item, for reload and resume.
  useEffect(() => {
    if (target === null && question) {
      const next = new URLSearchParams(params)
      next.set('question_id', String(question.id))
      setParams(next, { replace: true })
    }
  }, [target, question, params, setParams])
  useEffect(() => {
    setFeedback(null)
    setAnswer('')
    setError('')
  }, [question?.id])
  const work = useWork(question ? 'question:' + question.id + ':' + question.type : '')
  const text = work.store ? work.draft : answer

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!question || !text.trim() || pending || feedback) return
    setPending(true)
    setError('')
    try {
      if (work.store && question.type !== 'input' && work.w?.Step !== 'revise') {
        await work.act('revise', text)
        return
      }
      const record = await apiFetch<WritingRecord>('POST', `/api/v1/writing/${question.type}`, {
        question_id: question.id,
        question: question.prompt,
        user_answer: text.trim(),
      })
      setFeedback(record)
      await work.act('answer', text)
      refreshProgress()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('writing.submitError'))
    } finally {
      setPending(false)
    }
  }

  function next() {
    setFeedback(null)
    setAnswer('')
    setError('')
    const updated = new URLSearchParams(params)
    updated.delete('question_id')
    setParams(updated, { replace: true })
    setIndex((current) => current + 1)
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.backLink} to="/writing">
          {t('writing.topicList.backToList')}
        </Link>
        <h1 className={styles.title}>{t('writing.questionPractice')}</h1>
        <DailyPracticeProgress progress={progress} />
      </header>
      {queue.status === 'loading' && <p role="status">{t('common.loading')}</p>}
      {queue.status === 'error' && (
        <div role="alert">
          <p>{t('writing.questionLoadError')}</p>
          <Button variant="secondary" onClick={retry}>
            {t('writing.retry')}
          </Button>
        </div>
      )}
      {queue.status === 'ready' && !question && (!queue.data.length || target !== null) && (
        <div role="status">
          <p>{target === null ? t('writing.noQuestions') : ui('原题不可用，请重新选材')}</p>
          <Link to="/writing">{ui('重新选材')}</Link>
        </div>
      )}
      {queue.status === 'ready' && queue.data.length > 0 && target === null && !question && (
        <section className={styles.questionCard}>
          <h2>{t('writing.questionRoundComplete')}</h2>
          <Button
            variant="secondary"
            onClick={() => {
              setIndex(0)
              setInitial(null)
              retry()
            }}
          >
            {t('writing.newQuestionRound')}
          </Button>
        </section>
      )}
      {question && queue.status === 'ready' && (
        <section className={styles.questionCard} aria-labelledby="writing-single-question">
          <div className={styles.questionHeader}>
            <span className={styles.topicLabel}>{t(`writing.modes.${question.type}`)}</span>
            <span className={styles.progress}>
              {index + 1}/{queue.data.length}
            </span>
          </div>
          <h2 className={styles.topicTitle} id="writing-single-question">
            {question.prompt}
          </h2>
          {!work.done && !feedback && question.type === 'sentence' && (
            <RemotePracticeKnowledgeLinks
              path={`/api/v1/writing/questions/${question.id}/knowledge-links`}
              hints
            />
          )}
          {work.done && (
            <Recall
              w={work.w}
              again={() => {
                setFeedback(null)
                void work.act('retry')
              }}
            />
          )}
          {!work.done && (
            <form onSubmit={(event) => void submit(event)}>
              <label className={styles.answerLabel} htmlFor="writing-single-answer">
                {t('writing.answerLabel')}
              </label>
              <textarea
                id="writing-single-answer"
                className={styles.textarea}
                value={text}
                maxLength={1000}
                readOnly={pending || !!feedback}
                onChange={(event) =>
                  work.store ? work.change(event.target.value) : setAnswer(event.target.value)
                }
              />
              {!feedback && (
                <Button type="submit" loading={pending} disabled={!text.trim()}>
                  {work.store && question.type !== 'input' && work.w?.Step !== 'revise'
                    ? ui('保存初稿，开始修改')
                    : t('writing.submit')}
                </Button>
              )}
            </form>
          )}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          {feedback && (
            <div>
              <p role="status">
                {question.type === 'input' ||
                feedback.score !== 0 ||
                feedback.ai_feedback?.reference_answer ||
                feedback.ai_feedback?.issue_description ||
                feedback.ai_feedback?.corrected_sentence
                  ? t('writing.feedback.score') + ' ' + feedback.score
                  : ui('暂无批改，已保留定稿')}
              </p>
              {feedback.ai_feedback?.reference_answer && (
                <div className={styles.feedbackSection}>
                  <strong>{t('writing.feedback.reference')}</strong>
                  <p lang="ja">{feedback.ai_feedback.reference_answer}</p>
                </div>
              )}
              {feedback.ai_feedback?.corrected_sentence && (
                <p lang="ja">{feedback.ai_feedback.corrected_sentence}</p>
              )}
              {feedback.ai_feedback?.issue_description && <p>{feedback.ai_feedback.issue_description}</p>}
              <PracticeKnowledgeLinks links={feedback.knowledge_links} />
              <Button onClick={next}>
                {t(index + 1 < queue.data.length ? 'writing.nextQuestion' : 'writing.finish')}
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
