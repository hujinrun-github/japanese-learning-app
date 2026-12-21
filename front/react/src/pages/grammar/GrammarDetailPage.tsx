import {useInterfaceText} from '@/i18n/interfaceText'
import {grammarIntent,recordGrammarExposure} from './intent'
import { Recall, useWork } from '../study/Practice'
import {
  StudySupplement,
  StudyExampleRows,
  useStudySupplement,
} from '@/components/studycontent/StudySupplement'
import { FavoriteButton } from '@/pages/favorites/FavoriteButton'
import { DailyPracticeProgress } from '@/components/ui/DailyPracticeProgress'
import { useSourceAnchor } from '@/hooks/useSourceAnchor'
import { useState, useEffect } from 'react'
import { useLocation, useParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { speakExample } from '@/util/exampleAudio'
import type { GrammarPointWithStatus, QuizSubmission, QuizResult } from '@/types/api'
import { ErrataButton } from '@/components/ui/ErrataButton'
import { DictionaryButton } from '@/pages/search/ContextualSearch'
import { createMistake } from '@/api/mistakes'
import { buildGrammarMistakes } from '@/pages/mistakes/mistakeInput'
import { answerPartsFor, hasFullAnswer } from './quizAnswer'
import { grammarDeepLink } from './grammarDeepLink'
import { withPracticeTask } from '@/pages/studyplan/practiceTask'
import { translationRoundPath } from '@/pages/translation/grammarLink'
import { useGrammarPracticeProgress } from './useGrammarPracticeProgress'
import styles from './GrammarDetailPage.module.css'

export function GrammarDetailPage({ fromTranslation = false }: { fromTranslation?: boolean }) {
  const ui = useInterfaceText()

  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const supplement = useStudySupplement('grammar', Number(id) || undefined)
  const navigate = useNavigate()
  const { state, search, hash } = useLocation()
  const { quizOpen: initialQuizOpen, anchor } = grammarDeepLink(search, hash)
  const backToSearch = typeof state?.fromSearch === 'string' && state.fromSearch.startsWith('/search?')
  const params = new URLSearchParams(search)

  const [point, setPoint] = useState<GrammarPointWithStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { progress, refreshProgress } = useGrammarPracticeProgress(point?.jlpt_level ?? null, params)
  const listSearch =
    typeof state?.grammarListSearch === 'string'
      ? state.grammarListSearch
      : point
        ? new URLSearchParams({ level: point.jlpt_level }).toString()
        : ''
  const backPath = backToSearch
    ? state.fromSearch
    : withPracticeTask(listSearch ? `/grammar?${listSearch}` : '/grammar', params)
  const backLabel = t(backToSearch ? 'search.back' : 'grammar.detail.back')

  // Quiz state
  const [quizOpen, setQuizOpen] = useState(!fromTranslation||initialQuizOpen)
  const [revealed,reveal]=useState(false)
  const [opening,setOpening]=useState(false)
  const [changes, setAnswers] = useState<Record<number, string>>({})
  const [result, setResult] = useState<QuizResult | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const questions = point?.quiz_questions ?? []
  const firstIndex = Math.max(
    0,
    questions.findIndex((q) => 'quiz-' + q.id === anchor),
  )
  const index = firstIndex
  function showQuestion(n: number) {
    const q = questions[n]
    if (!q) return
    const next = new URLSearchParams(search)
    next.set('quiz', '1')
    navigate({ search: '?' + next, hash: '#quiz-' + q.id }, { state, replace: true })
    setQuizOpen(true)
  }
  function toggleQuiz() {
    if (!quizOpen) return showQuestion(index)
    const next = new URLSearchParams(search)
    next.delete('quiz')
    navigate({ search: next.toString(), hash: '' }, { state, replace: true })
    setQuizOpen(false)
  }
  const current = questions[index]
  const key = (question: number) => 'grammar:' + id + ':' + question
  const work = useWork(current ? key(current.id) : '')
  const track = work.store && !fromTranslation
  const saved = track ? work.store?.state?.Practice : null
  const answers: Record<number, string> = {}
  for (const q of questions) answers[q.id] = changes[q.id] ?? saved?.[key(q.id)]?.Draft ?? ''
  function respond(question: number, value: string) {
    if (track) work.change(value)
    setAnswers((a) => ({ ...a, [question]: value }))
  }
  // Do not render the answer key until the server records the help. A lesson
  // explanation covers this point's examples, never neighbouring points.
  async function explain(){
    if(revealed){reveal(false);return}
    if(!point||opening)return
    setOpening(true)
    try{
      work.flush()
      if(await recordGrammarExposure(point,work.store))reveal(true)
    }finally{setOpening(false)}
  }
  const locked = !!track && work.done && !result
  async function redo() {
    reveal(false)
    if (track) {
      for (const q of questions) {
        if (
          saved?.[key(q.id)]?.Step === 'done' &&
          !(await work.store?.send({
            Op: 'practice',
            Mode: 'retry',
            ID: key(q.id),
            Page: location.pathname + search + hash,
          }))
        )
          return
      }
    }
    setResult(null)
    setAnswers({})
    showQuestion(0)
  }
  const canSubmitQuiz =
    questions.length > 0 && questions.every((question) => (answers[question.id] ?? '').trim() !== '')

  // Neighbor navigation
  const [prevId, setPrevId] = useState<number | null>(null)
  const [nextId, setNextId] = useState<number | null>(null)

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void loadPoint(Number(id), controller.signal)
    return () => controller.abort()
  }, [id])

  // 勘误「返回原题」带来的锚点：等内容渲染完成后再滚动到例句区或指定测验题。
  useEffect(() => {
    setQuizOpen(!fromTranslation||initialQuizOpen)
    reveal(false)
  }, [id, initialQuizOpen])

  const isQuizTarget = anchor?.startsWith('quiz-') ?? false
  const anchorExample=anchor?.startsWith('example')
  useEffect(()=>{
    if(anchorExample&&point?.id===Number(id)&&!revealed)void explain()
  },[anchor,point?.id,id])
  useSourceAnchor(
    anchorExample&&!revealed?null:anchor,
    !loading && point?.id === Number(id) && (!isQuizTarget || quizOpen),
    isQuizTarget ? 'quiz' : 'examples',
  )

  async function loadPoint(pointId: number, signal: AbortSignal) {
    setLoading(true)
    setError('')
    setAnswers({})
    setResult(null)
    setPrevId(null)
    setNextId(null)
    try {
      const data = await apiFetch<GrammarPointWithStatus>(
        'GET',
        `/api/v1/grammar/${pointId}`,
        undefined,
        signal,
      )
      if (signal.aborted) return
      setPoint(data)
      // Fetch neighbors after point is loaded so we know the level
      loadNeighbors(pointId, data.jlpt_level, signal)
    } catch (err) {
      if (!signal.aborted) setError(err instanceof Error ? err.message : 'Failed to load')
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }

  async function loadNeighbors(pointId: number, level: string, signal: AbortSignal) {
    try {
      const all = await apiFetch<GrammarPointWithStatus[]>(
        'GET',
        `/api/v1/grammar?level=${level}`,
        undefined,
        signal,
      )
      if (signal.aborted || !all || all.length === 0) return
      const ids = all.map((p) => p.id)
      const idx = ids.indexOf(pointId)
      setPrevId(idx > 0 ? ids[idx - 1] : null)
      setNextId(idx < ids.length - 1 ? ids[idx + 1] : null)
    } catch {
      // non-critical, ignore
    }
  }

  async function handleSubmitQuiz() {
    if (!point || !canSubmitQuiz || submitting) return
    setSubmitting(true)
    try {
      const submissions: QuizSubmission[] = point.quiz_questions.map((q) => ({
        question_id: q.id,
        answer: answers[q.id] ?? '',
      }))
      const res = await apiFetch<QuizResult>('POST', `/api/v1/grammar/${point.id}/quiz`, submissions)
      setResult(res)
      if (track) {
        work.flush()
        for (const q of questions) {
          if (saved?.[key(q.id)]?.Step !== 'done')
            await work.store?.send({
              Op: 'practice',
              Mode: 'answer',
              ID: key(q.id),
              Page: location.pathname + search + hash,
              Text: answers[q.id],
            })
        }
      }
      refreshProgress()
      const mistakes = buildGrammarMistakes(point.id, point.quiz_questions, res.results ?? [])
      for (const input of mistakes) {
        createMistake(input).catch((err) => {
          console.error('[grammar] failed to record quiz mistake', input.item_key, err)
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submit failed')
    } finally {
      setSubmitting(false)
    }
  }

  function openNeighbor(pointId: number) {
    const path = `/grammar/${pointId}`
    navigate(fromTranslation ? translationRoundPath(params, path) : withPracticeTask(path, params), {
      state,
      replace: fromTranslation,
    })
  }

  if (loading) {
    return (
      <div className={styles.page} style={{ display: 'flex', justifyContent: 'center', paddingTop: '80px' }}>
        <Spinner size="lg" />
      </div>
    )
  }

  if (error || !point) {
    return (
      <div className={styles.page}>
        <p style={{ color: 'var(--color-error)' }}>{error || 'Not found'}</p>
        {!fromTranslation && (
          <Button variant="secondary" onClick={() => navigate(backPath)}>
            ← {backLabel}
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className={styles.page}>
      {!fromTranslation && (
        <button className={styles.back} onClick={() => navigate(backPath)}>
          ← {backLabel}
        </button>
      )}

      <div className={styles.nameRow}>
        <h1 className={styles.name} lang="ja">
          {questions.length&&!result&&!revealed?ui(grammarIntent(point)):point.name}
        </h1>
        <FavoriteButton target={{ kind: 'grammar', key: String(point.id) }} />
        <ErrataButton key={point.id} module="grammar" itemKey={String(point.id)} label={ui(grammarIntent(point))} />
        <Badge level={point.jlpt_level} size="sm" />
        {point.user_status && <StatusBadge status={point.user_status} />}
      </div>
      <DailyPracticeProgress progress={progress} />
      {quizOpen && <p>{ui('先独立补全句子，再换到下一个语境。查看例句会记录为辅助。')}</p>}
      {questions.length>0&&<section className="coast-block">
        <small>{ui('语境观察')}</small><p>{ui(grammarIntent(point))} · {point.id===1&&point.name==='〜は〜です'?ui('第一次见面，告诉对方你是学生。'):point.name==='〜が好きです／嫌いです'?ui('朋友问你喜欢什么。先想好喜欢的对象，再说完整句子。'):ui('先看句子在表达什么，再选择合适的说法。')}</p>
        <button aria-expanded={revealed} disabled={opening} onClick={explain}>{revealed?ui('收起讲解'):ui('查看接续、用法与例句')}</button>
      </section>}
      {(revealed||!questions.length||!!result)&&<section className="coast-block">
        <p className={styles.meaning}>{point.meaning}</p>

        {/* Conjunction rule */}
        {point.conjunction_rule && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>{t('grammar.detail.conjunction')}</div>
            <div className={styles.codeBlock}>{point.conjunction_rule}</div>
          </div>
        )}

        {/* Usage note */}
        {point.usage_note && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>{t('grammar.detail.usage')}</div>
            <p className={styles.usageNote}>{point.usage_note}</p>
          </div>
        )}

        <StudySupplement
          detail={supplement}
          existing={[point.meaning, point.name, point.conjunction_rule, point.usage_note]}
          examples={false}
          query={params.get('q')}
        />

        {/* Examples */}
        {(Boolean(point.examples?.length) || Boolean(supplement?.examples?.length)) && (
          <div className={styles.section} id="examples" tabIndex={-1}>
            <div className={styles.sectionTitle}>{t('grammar.detail.examples')}</div>
            <div className={styles.exampleList}>
              {point.examples?.map((ex, i) => (
                <div
                  key={ex.id ?? i}
                  id={ex.id ? `example-${ex.id}` : undefined}
                  tabIndex={ex.id ? -1 : undefined}
                  className={styles.exampleItem}
                >
                  <div className={styles.exampleJaRow}>
                    {ex.furigana_html ? (
                      <div
                        className={styles.exampleJa}
                        lang="ja"
                        data-dictionary-text
                        dangerouslySetInnerHTML={{ __html: ex.furigana_html }}
                      />
                    ) : (
                      <div className={styles.exampleJa} lang="ja" data-dictionary-text>
                        {ex.japanese}
                      </div>
                    )}
                    <DictionaryButton text={ex.japanese} compact />
                    <button
                      className={styles.speakBtn}
                      onClick={() => speakExample(ex.japanese)}
                      title={t('search.pronunciation')}
                      aria-label="Read aloud"
                    >
                      {t('search.pronunciation')}
                    </button>
                    {ex.id && (
                      <ErrataButton
                        module="grammar"
                        itemKey={`${point.id}:example:${ex.id}`}
                        label={ex.japanese}
                      />
                    )}
                  </div>
                  <div className={styles.exampleZh}>{ex.chinese}</div>
                  {ex.id &&
                    supplement?.translations?.[ex.id]?.map((text) => (
                      <div className={styles.exampleZh} key={text}>
                        {text}
                      </div>
                    ))}
                </div>
              ))}
            </div>
            {Boolean(supplement?.examples?.length) && (
              <ol className={styles.exampleList}>
                <StudyExampleRows detail={supplement} />
              </ol>
            )}
          </div>
        )}
      </section>}
      {!questions.length && <p>{ui('暂时只有例句。练习题待补充，可先朗读或收藏。')}</p>}
      {/* Quiz */}
      {point.quiz_questions && point.quiz_questions.length > 0 && (
        <div className={styles.section} id="quiz" tabIndex={-1}>
          <button className={styles.quizToggle} aria-expanded={quizOpen} onClick={toggleQuiz}>
            <span>{t('grammar.detail.quiz.title')}</span>
            <span className={`${styles.chevron} ${quizOpen ? styles.chevronOpen : ''}`}>▼</span>
          </button>

          {quizOpen && (
            <div className={styles.quizBody}>
              {result && (
                <div className={styles.scoreCard}>
                  <p>{ui('本次测验 · 首答与订正分别保留')}</p><div className={styles.scoreBig}>{result.score}</div>
                  <div className={styles.scoreLabel}>
                    {t('grammar.detail.quiz.score', { score: result.score })}
                  </div>
                </div>
              )}

              {!result && (
                <div className="coast-line">
                  <strong>
                    {ui('语境')} {index + 1} / {questions.length}
                  </strong>
                  {!locked&&track&&current&&(work.w?.Aid?<small>{ui('已用辅助 ·')} {current.type!=='fill_blank'?ui('对照主语和谓语，再选对应表达'):ui('先辨认说话对象和句中成分，再填助词')}</small>:<button type="button" disabled={work.busy} onClick={()=>{work.flush();void work.act('aid','本题提示')}}>{ui('只看本题提示')}</button>)}
                  {questions.length === 1 && <small>{ui('暂无同考点新语境，保留待练')}</small>}
                </div>
              )}
              {locked && <Recall w={work.w} again={redo}><p>{current?.prompt}</p><p>{current?.explanation}</p></Recall>}
              {!locked &&
                point.quiz_questions.map((q, i) => {
                  if (!result && i !== index) return null
                  const itemResult = result?.results.find((r) => r.question_id === q.id)
                  const answerParts = itemResult ? answerPartsFor(q.type, q.prompt) : null
                  return (
                    <div key={q.id} id={`quiz-${q.id}`} tabIndex={-1} className={styles.question}>
                      <div className={styles.questionPrompt} lang="ja">{q.prompt}</div>
                      <ErrataButton module="grammar" itemKey={`${point.id}:quiz:${q.id}`} label={q.prompt} />

                      {q.type === 'fill_blank' ? (
                        <input
                          className={styles.fillInput}
                          type="text"
                          placeholder={t('grammar.detail.quiz.placeholder')}
                          value={answers[q.id] ?? ''}
                          onChange={(e) => respond(q.id, e.target.value)}
                          disabled={!!result}
                        />
                      ) : (
                        <div className={styles.options}>
                          {q.options?.map((opt) => {
                            const selected = answers[q.id] === opt
                            let cls = styles.option
                            if (itemResult) {
                              if (opt === itemResult.expected) cls += ` ${styles.resultCorrect}`
                              else if (selected && !itemResult.correct) cls += ` ${styles.resultWrong}`
                            } else if (selected) {
                              cls += ` ${styles.optionSelected}`
                            }
                            return (
                              <label key={opt} className={cls}>
                                <input
                                  type="radio"
                                  name={`q-${q.id}`}
                                  value={opt}
                                  checked={selected}
                                  onChange={() => !result && respond(q.id, opt)}
                                  disabled={!!result}
                                />
                                {opt}
                              </label>
                            )
                          })}
                        </div>
                      )}

                      {itemResult && (
                        <>
                          <div
                            className={`${styles.resultLabel} ${itemResult.correct ? styles.labelCorrect : styles.labelWrong}`}
                          >
                            {itemResult.correct
                              ? t('grammar.detail.quiz.correct')
                              : t('grammar.detail.quiz.wrong')}
                          </div>
                          {!itemResult.correct &&
                            itemResult.expected &&
                            !hasFullAnswer(itemResult.explanation ?? '') && (
                              <div className={styles.correctAnswer}>
                                {t('grammar.detail.quiz.correctAnswer')}：{answerParts?.before}
                                <strong>{itemResult.expected}</strong>
                                {answerParts?.after}
                              </div>
                            )}
                          {itemResult.explanation && (
                            <div className={styles.explanation}><strong>{itemResult.correct?ui('语境用法正确'):ui('对照原句订正')}</strong><p>{saved?.[key(q.id)]?.First.Result}</p>
                              {t('grammar.detail.quiz.explanation')}：{itemResult.explanation}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}

              {result && (
                <div className="coast-actions">
                  <button onClick={redo}>{ui('遮答重做')}</button>
                  <button onClick={() => navigate('/study?view=review')}>{ui('回顾')}</button>
                </div>
              )}
              {!result && !locked && (
                <div className={styles.submitRow}>
                  {index > 0 && <button onClick={() => showQuestion(index - 1)}>{ui('上一题')}</button>}
                  {!canSubmitQuiz && (
                    <Button
                      disabled={!current || !answers[current.id]?.trim()}
                      onClick={() => showQuestion(questions.findIndex((q) => !answers[q.id]?.trim()))}
                    >
                      {ui('换个语境')}
                    </Button>
                  )}
                  {canSubmitQuiz && (
                    <Button onClick={handleSubmitQuiz} loading={submitting} disabled={!canSubmitQuiz}>
                      {t('grammar.detail.quiz.submit')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Prev / Next navigation */}
      <div className={styles.navRow}>
        <Button variant="secondary" disabled={!prevId} onClick={() => prevId && openNeighbor(prevId)}>
          ← {t('grammar.detail.prev')}
        </Button>
        <Button variant="secondary" disabled={!nextId} onClick={() => nextId && openNeighbor(nextId)}>
          {t('grammar.detail.next')} →
        </Button>
      </div>
    </div>
  )
}
