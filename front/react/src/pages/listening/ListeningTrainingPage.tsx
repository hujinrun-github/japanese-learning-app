import {useInterfaceText} from '@/i18n/interfaceText'
import { withBack } from '../study/library'
import { FavoriteButton } from '@/pages/favorites/FavoriteButton'
import { useFavorites } from '@/pages/favorites/FavoritesProvider'
import { useSourceAnchor } from '@/hooks/useSourceAnchor'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { completeListening, getListeningMaterials, getListeningSession, saveListeningProgress, submitListeningAttempt } from '@/api/listening'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { DictionaryButton } from '@/pages/search/ContextualSearch'
import { PracticeKnowledgeLinks } from '@/pages/search/PracticeKnowledgeLinks'
import { useLookup } from '@/pages/search/useLookup'
import type { ListeningAttempt, ListeningKnowledgeLinks, ListeningPhase, ListeningSession, ListeningStage, SaveListeningProgress } from '@/types/listening'
import { answerList, audioSourceLabel, canSubmitAnswers, formatDueDate, getListeningFilters, getListeningStepAction, listeningPath, needsBlindBaseline, nextUnpracticedMaterial, restoreExercise, sentenceBounds, shouldReportPlaybackError, STAGE_LABELS } from './listeningFlow'
import { ListeningQuestions } from './ListeningQuestions'
import { ListeningSentenceDictation } from './ListeningSentenceDictation'
import styles from './ListeningPage.module.css'

type Exercise = ReturnType<typeof restoreExercise>
type SentenceRange = { index: number; start: number; end: number; slow: boolean }
const stages: ListeningStage[] = ['blind', 'intensive', 'retest', 'completed']

export function ListeningTrainingPage() {
  const { id } = useParams()
  const [search] = useSearchParams()
  const filters = getListeningFilters(search)
  const requestedSentence = search.get('sentence')
  const favoriteSentence = requestedSentence && /^\d+$/.test(requestedSentence) ? Number(requestedSentence) : null
  return <ListeningTraining key={`${listeningPath(filters, Number(id))}:${favoriteSentence}`}
    materialID={Number(id)} filters={filters} favoriteSentence={favoriteSentence} />
}

function ListeningTraining({ materialID, filters, favoriteSentence }: {
  materialID: number; filters: ReturnType<typeof getListeningFilters>; favoriteSentence: number | null
}) {
  const ui = useInterfaceText()

  const navigate = useNavigate()
  const favorites = useFavorites()
  const backPath = listeningPath(filters)
  const [session, setSession] = useState<ListeningSession | null>(null)
  const [exercise, setExercise] = useState<Exercise>(() => restoreExercise())
  // A review view has its own player and selected sentence.
  const [review, setReview] = useState<{ stage: ListeningStage; sentenceIndex: number } | null>(null)
  const stateRef = useRef(exercise)
  const mediaRef = useRef<HTMLAudioElement>(null)
  const positionRef = useRef(0)
  const lastSavedPosition = useRef(0)
  const rangeRef = useRef<SentenceRange | null>(null)
  const loopRef = useRef(false)
  const saveChain = useRef<Promise<unknown>>(Promise.resolve())
  const saveVersion = useRef(0)
  const mutatingRef = useRef(false)
  const nextRequest = useRef<AbortController | null>(null)
  const keys = useRef<Record<string, string>>({})
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [heard, setHeard] = useState<Set<number>>(new Set())
  const [aided,setAided] = useState(false)
  const [slowed,setSlowed]=useState<Set<number>>(new Set())
  const lastSample=useRef<number>()
  const [mediaError, setMediaError] = useState('')
  const [busy, setBusy] = useState(false)
  const [nextStatus, setNextStatus] = useState<'idle' | 'loading' | 'empty' | 'error'>('idle')
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'failed'>('saved')
  const [showJapanese, setShowJapanese] = useState(false)
  const [showChinese, setShowChinese] = useState(false)
  const [rate, setRate] = useState(1)
  const [looping, setLooping] = useState(false)
  const [sentencePlayback, setSentencePlayback] = useState<{ index: number; slow: boolean; paused: boolean } | null>(null)
  const stage = review?.stage ?? exercise.stage
  const reviewingAnswers = session?.attempts.some((attempt) => attempt.phase === (stage === 'completed' ? 'retest' : stage))
  const { result: linkLookup } = useLookup<ListeningKnowledgeLinks>(
    !loading && session && (stage === 'intensive' || reviewingAnswers)
      ? `/api/v1/listening/materials/${materialID}/knowledge-links?stage=${stage}&cycle=${session.progress.cycle}`
      : null,
  )
  const knowledge = linkLookup.status === 'ready' ? linkLookup.data : undefined

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    if (!Number.isInteger(materialID) || materialID <= 0) {
      setError('听力素材编号无效')
      setLoading(false)
      return
    }
    getListeningSession(materialID, controller.signal).then((data) => {
      if (controller.signal.aborted) return
      const restored = restoreExercise(data.progress)
      setSession(data)
      publish(restored)
      const hasFavorite = favoriteSentence !== null && data.lesson.sentences.some(sentence => sentence.index === favoriteSentence)
      setReview(hasFavorite ? { stage: 'intensive', sentenceIndex: favoriteSentence } : null)
      positionRef.current = restored.positionMs
      lastSavedPosition.current = restored.positionMs
      setShowJapanese(false)
      setAided(false)
      setSlowed(new Set())
      lastSample.current=undefined
      setHeard(new Set())
      setShowChinese(false)
      setMediaError('')
      setSaveStatus('saved')
      setRate(1)
      stopSentenceLoop()
      keys.current = {}
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(message(err, '听力训练加载失败'))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [materialID, retry, favoriteSentence])

  useEffect(() => () => {
    nextRequest.current?.abort()
  }, [])

  function publish(next: Exercise) {
    stateRef.current = next
    setExercise(next)
  }

  function snapshot(next: Exercise, restart: boolean, positionMs: number): SaveListeningProgress {
    const phase = next.stage === 'blind' || next.stage === 'retest' ? next.stage : null
    const submitted = phase && session?.attempts.some((attempt) => attempt.phase === phase)
    const maxPosition = Math.max(0, ...(session?.lesson.sentences.map((sentence) => sentence.end_ms) ?? []))
    return {
      expected_cycle: session?.progress.cycle ?? 1,
      ...(restart ? { restart: true } : {}),
      stage: next.stage,
      sentence_index: next.sentenceIndex,
      position_ms: Math.min(maxPosition, Math.max(0, Math.round(positionMs))),
      draft_answers: phase && !submitted ? { phase, answers: answerList(session?.questions ?? [], next.answers[phase]), assisted: next.assisted[phase] } : null,
    }
  }

  function persist(next = stateRef.current, restart = false, positionMs = positionRef.current) {
    const payload = snapshot(next, restart, positionMs)
    const version = ++saveVersion.current
    setSaveStatus('saving')
    // Serialize writes so an older playback checkpoint cannot overwrite a later answer or stage.
    const task = saveChain.current.catch(() => undefined).then(() => saveListeningProgress(materialID, payload))
    saveChain.current = task
    void task.then(() => {
      if (version === saveVersion.current) setSaveStatus('saved')
    }, () => {
      if (version === saveVersion.current) setSaveStatus('failed')
    })
    return task
  }

  function clearSentenceRange() {
    rangeRef.current = null
    setSentencePlayback(null)
  }

  function stopSentenceLoop() {
    clearSentenceRange()
    loopRef.current = false
    setLooping(false)
  }

  function resetPlayer() {
    const media = mediaRef.current
    if (media) {
      media.pause()
      media.playbackRate = 1
    }
    stopSentenceLoop()
    setShowJapanese(false)
    setShowChinese(false)
    setRate(1)
  }

  async function changeStage(stage: ListeningStage) {
    if (mutatingRef.current) return
    mutatingRef.current = true
    setBusy(true)
    setError('')
    resetPlayer()
    const next = { ...stateRef.current, stage }
    try {
      const progress = await persist(next, false, 0)
      positionRef.current = lastSavedPosition.current = progress.position_ms
      setReview(null)
      publish(next)
      setSession((current) => current ? { ...current, progress } : current)
    } catch (err) { setError(message(err, '阶段保存失败，请重试')) }
    finally { mutatingRef.current = false; setBusy(false) }
  }

  function chooseAnswer(questionID: string, option: number) {
    if (review || mutatingRef.current) return
    const current = stateRef.current
    if (current.stage !== 'blind' && current.stage !== 'retest') return
    const phase = current.stage
    const next = { ...current, answers: { ...current.answers, [phase]: { ...current.answers[phase], [questionID]: option } } }
    publish(next)
    void persist(next).catch(() => undefined)
  }

  async function submit(phase: ListeningPhase) {
    if (!session || mediaError || !heard.has(-1) || mutatingRef.current || !canSubmitAnswers(session.questions, stateRef.current.answers[phase])) return
    mutatingRef.current = true
    setBusy(true)
    setError('')
    mediaRef.current?.pause()
    try {
      await saveChain.current.catch(() => undefined)
      const key = `${session.progress.cycle}:${phase}`
      keys.current[key] ??= crypto.randomUUID()
      const attempt = await submitListeningAttempt(materialID, {
        phase, answers: answerList(session.questions, stateRef.current.answers[phase]), assisted: stateRef.current.assisted[phase], idempotency_key: keys.current[key],
      })
      setSession((current) => current ? { ...current, attempts: [...current.attempts.filter((item) => item.phase !== phase), attempt] } : current)
      if (phase === 'blind') {
        const firstError = attempt.results.find(r => !r.correct)
        const next = { ...stateRef.current, stage: 'intensive' as const, sentenceIndex:firstError?.evidence_sentence_index ?? 0 }
        positionRef.current = (sentenceBounds(session.lesson.sentences[next.sentenceIndex])?.start || 0)*1000
        const progress = await persist(next)
        publish(next)
        setSession((current) => current ? { ...current, progress } : current)
      }
    } catch (err) { setError(message(err, '提交失败，请重试；重复点击不会重复记录')) }
    finally { mutatingRef.current = false; setBusy(false) }
  }

  async function finish() {
    if (mutatingRef.current) return
    mutatingRef.current = true
    setBusy(true)
    setError('')
    resetPlayer()
    try {
      await saveChain.current.catch(() => undefined)
      const progress = await completeListening(materialID)
      setReview(null)
      publish({ ...stateRef.current, stage: 'completed' })
      setSession((current) => current ? { ...current, progress } : current)
    } catch (err) { setError(message(err, '完成训练失败，请重试')) }
    finally { mutatingRef.current = false; setBusy(false) }
  }

  async function restart() {
    if (mutatingRef.current) return
    mutatingRef.current = true
    setBusy(true)
    setError('')
    positionRef.current = 0
    try {
      const next = { ...restoreExercise(), bookmarks: stateRef.current.bookmarks }
      await persist(next, true)
      setNextStatus('idle')
      setRetry((value) => value + 1)
    } catch (err) { setError(message(err, '新一轮训练创建失败')) }
    finally { mutatingRef.current = false; setBusy(false) }
  }

  async function openNextMaterial() {
    if (mutatingRef.current) return
    const controller = new AbortController()
    nextRequest.current = controller
    mutatingRef.current = true
    setNextStatus('loading')
    try {
      const catalog = await getListeningMaterials(filters.level, 'new', controller.signal)
      if (controller.signal.aborted) return
      const next = nextUnpracticedMaterial(catalog.materials, materialID)
      if (next) {
        navigate(listeningPath(filters, next.id))
        window.scrollTo(0, 0)
      } else {
        setNextStatus('empty')
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        console.error('[listening] failed to load next unpracticed material', err)
        setNextStatus('error')
      }
    } finally {
      mutatingRef.current = false
      nextRequest.current = null
    }
  }

  function syncSentencePlayback(media: HTMLAudioElement) {
    const range = rangeRef.current
    if (range) setSentencePlayback({ index: range.index, slow: range.slow, paused: media.paused })
  }

  function startSentencePlayback(media: HTMLAudioElement, range: SentenceRange) {
    const playback = media.play()
    syncSentencePlayback(media)
    void playback.catch((error: unknown) => {
      if (mediaRef.current === media && rangeRef.current === range && media.paused && shouldReportPlaybackError(error)) {
        clearSentenceRange()
        setMediaError('音频播放失败，请重试或检查音频资源')
      }
    })
  }

  function toggleSentencePlayback(index: number, slow = false) {
    const media = mediaRef.current
    if (!media || mutatingRef.current) return
    const range = rangeRef.current
    if (!range || range.index !== index || media.ended || media.currentTime >= range.end) {
      playSentence(index, slow)
      return
    }
    if (range.slow === slow && !media.paused) {
      media.pause()
      return
    }
    range.slow = slow
    if (slow) media.playbackRate = 0.75
    startSentencePlayback(media, range)
  }

  function playSentence(index: number, slow = false) {
    if (mutatingRef.current) return
    const sentence = session?.lesson.sentences.find((item) => item.index === index)
    const bounds = sentence ? sentenceBounds(sentence) : null
    const media = mediaRef.current
    if (!bounds || !media) return
    if (review) {
      setReview({ ...review, sentenceIndex: index })
    } else {
      publish({ ...stateRef.current, sentenceIndex: index })
      positionRef.current = bounds.start * 1000
      void persist().catch(() => undefined)
    }
    const range = { ...bounds, index, slow }
    rangeRef.current = range
    media.currentTime = range.start
    media.playbackRate = slow ? 0.75 : rate
    startSentencePlayback(media, range)
  }

  function onTimeUpdate() {
    const media = mediaRef.current
    if (!media || mutatingRef.current) return
    const current = stateRef.current
    if (!review && !media.paused && media.playbackRate < 1 && (current.stage === 'blind' || current.stage === 'retest') && !current.assisted[current.stage]) {
      const next = { ...current, assisted: { ...current.assisted, [current.stage]: true } }
      publish(next)
      void persist(next).catch(() => undefined)
    }
    const covered = (start:number,end:number) => {
      for (let i=0;i<media.played.length;i++) {
        if(media.played.start(i)<=start+0.08 && media.played.end(i)>=end-0.08) return true
      }
      return false
    }
    const from=lastSample.current
    lastSample.current=media.currentTime
    if(from!==undefined&&!media.seeking&&media.playbackRate<1&&media.currentTime>from&&covered(from,media.currentTime)){
      const played=(session?.lesson.sentences||[]).filter(line=>{
        const b=sentenceBounds(line)
        return b && Math.min(media.currentTime,b.end)-Math.max(from,b.start)>.015
      }).map(line=>line.index)
      if(played.some(i=>!slowed.has(i)))setSlowed(previous=>new Set([...previous,...played]))
    }
    const heardNow = (session?.lesson.sentences || []).filter(s => {
      const b=sentenceBounds(s)
      return b && covered(b.start,b.end)
    }).map(s=>s.index)
    if(covered(0,media.duration)) heardNow.push(-1)
    if(heardNow.some(i=>!heard.has(i))) setHeard(new Set([...heard,...heardNow]))
    const range = rangeRef.current
    if (range && !media.paused && media.currentTime >= range.end) {
      if (loopRef.current) media.currentTime = range.start
      else {
        clearSentenceRange()
        media.pause()
        media.currentTime = range.end
      }
    }
    if (review) return
    positionRef.current = media.currentTime * 1000
    if (Math.abs(positionRef.current - lastSavedPosition.current) >= 4000) {
      lastSavedPosition.current = positionRef.current
      void persist().catch(() => undefined)
    }
  }

  useSourceAnchor(favoriteSentence === null ? null : `listening-sentence-${favoriteSentence}`,
    !loading && review?.stage === 'intensive')

  if (loading) return <div className={styles.page}><div className={styles.loading}><Spinner /><span>{ui('正在恢复听力训练…')}</span></div></div>
  if (!session) return <div className={styles.page}><Link to={backPath}>{ui('返回听力库')}</Link><div className={styles.error} role="alert"><p>{error}</p><Button onClick={() => setRetry((value) => value + 1)}>{ui('重试加载')}</Button></div></div>

  const { lesson, questions, attempts } = session
  const bookmarkCount = favorites?.status === 'ready'
    ? lesson.sentences.filter(sentence => favorites.keys.has(`listening_sentence/${materialID}:${sentence.index}`)).length
    : exercise.bookmarks.length
  const completed = exercise.stage === 'completed'
  const blind = attempts.find((attempt) => attempt.phase === 'blind')
  const retest = attempts.find((attempt) => attempt.phase === 'retest')
  const phase = stage === 'retest' ? 'retest' : 'blind'
  const result = phase === 'blind' ? blind : retest
  const sentenceIndex = review?.sentenceIndex ?? exercise.sentenceIndex
  const currentSentence = lesson.sentences.find((sentence) => sentence.index === sentenceIndex) ?? lesson.sentences[0]
  const aligned = !!currentSentence && !!sentenceBounds(currentSentence)
  const mediaURL = lesson.audio_url || lesson.video_url
  const trainingReady = session.training_ready ?? (!!mediaURL && questions.length > 0 && lesson.sentences.length > 0 && lesson.sentences.every((sentence) => !!sentenceBounds(sentence)))
  const baselineNeeded = needsBlindBaseline(trainingReady, exercise.stage, attempts)
  const intensive = stage === 'intensive'
  const stepAction = (target: ListeningStage) => getListeningStepAction(exercise.stage, target, trainingReady, !!mediaURL, attempts)
  const unavailableHint = questions.length === 0
    ? '这篇素材暂未配置理解题，目前可逐句精听。'
    : '完整训练所需的素材待补充，暂无法复测。'
  const stepHint = completed ? ''
    : !trainingReady ? unavailableHint
    : baselineNeeded ? '理解题已补充，完成首次作答后即可复测。'
    : !blind ? '提交盲听答案后，可进入逐句精听。'
    : !retest ? '提交复测答案后，可查看训练结果。' : ''

  function selectStep(target: ListeningStage) {
    if (target === stage || mutatingRef.current) return
    const action = stepAction(target)
    if (action === 'locked') return
    if (action === 'advance') {
      void changeStage(target)
      return
    }
    const media = mediaRef.current
    if (!review && media && media.readyState >= HTMLMediaElement.HAVE_METADATA) {
      positionRef.current = media.currentTime * 1000
      void persist().catch(() => undefined)
    }
    resetPlayer()
    setReview(target === exercise.stage ? null : { stage: target, sentenceIndex: exercise.sentenceIndex })
  }

  return <div className={styles.page}>
    <div className={styles.practiceNav}><Link to={backPath}>{ui('返回听力库')}</Link><span className={styles.muted} role="status">{saveStatus === 'saving' ? ui('正在保存…') : saveStatus === 'failed' ? ui('保存失败') : ui('进度已保存')}</span></div>
    <header className={styles.header}><div><p className={styles.eyebrow}>{ui('教材精听')}</p><h1 lang="ja">{lesson.title}</h1></div><div className={styles.sentenceActions}><Badge level={lesson.jlpt_level} /><FavoriteButton target={{ kind: 'listening', key: String(materialID) }} /></div></header>
    <nav className={styles.stepNav} aria-label={ui('训练步骤')} aria-describedby={stepHint ? 'listening-step-hint' : undefined}>
      <ol className={styles.steps}>{stages.map((item, index) => <li key={item}>
        <button
          type="button"
          aria-current={stage === item ? 'step' : undefined}
          aria-disabled={busy || undefined}
          disabled={stepAction(item) === 'locked'}
          onClick={() => selectStep(item)}
        >
          <span aria-hidden="true">{index + 1}</span>{STAGE_LABELS[item]}
        </button>
      </li>)}</ol>
      {stepHint && <p id="listening-step-hint" className={styles.muted}>{stepHint}</p>}
    </nav>
    {error && <div className={styles.error} role="alert">{error}<p>{ui('请重试刚才的操作，或重新加载已保存进度。')}</p><button className={styles.secondaryButton} type="button" onClick={() => setRetry((value) => value + 1)}>{ui('重新加载已保存进度')}</button></div>}
    {saveStatus === 'failed' && <div className={styles.error} role="alert">{ui('最新进度尚未保存。')}<Button variant="secondary" onClick={() => { void persist().catch(() => undefined) }}>{ui('重试保存')}</Button></div>}

    {stage !== 'completed' && <section className={styles.playerPanel} aria-label={ui('听力播放器')}>
      <div><h2>{STAGE_LABELS[stage]} · {audioSourceLabel(session.audio_source)}</h2><p className={styles.muted}>{intensive ? ui('选择一句，反复听清楚；日文和中文可以分别打开。') : ui('先不看文本，听完整段音频，再回答理解题。可重听，本训练不计为 JLPT 模考。')}</p></div>
      {mediaURL ? <audio hidden={!!mediaError} key={`${stage}:${mediaURL}`} ref={mediaRef} controls preload="metadata" src={mediaURL} aria-label={ui('教材听力音频')}
        onLoadedMetadata={({ currentTarget: media }) => {
          setHeard(new Set())
          if (!review && intensive) media.currentTime = positionRef.current / 1000
          media.playbackRate = rate
        }}
        onTimeUpdate={onTimeUpdate}
        onPlay={({ currentTarget }) => {lastSample.current=currentTarget.currentTime;syncSentencePlayback(currentTarget)}}
        onSeeking={()=>{lastSample.current=undefined}}
        onPause={({ currentTarget: media }) => {
          syncSentencePlayback(media)
          if (!review && !mutatingRef.current && media.paused) {
            positionRef.current = lastSavedPosition.current = media.currentTime * 1000
            void persist().catch(() => undefined)
          }
        }}
        onEnded={({ currentTarget: media }) => {
          onTimeUpdate()
          const range = rangeRef.current
          if (range && loopRef.current) {
            media.currentTime = range.start
            startSentencePlayback(media, range)
          } else {
            clearSentenceRange()
          }
        }}
        onSeeked={({ currentTarget: media }) => {
          lastSample.current=media.currentTime
          const range = rangeRef.current
          if (range && (media.currentTime < range.start - 0.01 || media.currentTime > range.end + 0.01)) {
            stopSentenceLoop()
          }
          if (review || mutatingRef.current) return
          positionRef.current = media.currentTime * 1000
          void persist().catch(() => undefined)
        }}
        onRateChange={() => {
          const playbackRate = mediaRef.current?.playbackRate ?? 1
          lastSample.current=mediaRef.current?.currentTime
          setRate(playbackRate)
        }}
        onError={() => {
          stopSentenceLoop()
          setMediaError(ui('音频无法加载，请重试或查看原文。'))
        }} /> : <p className={styles.error}>{ui('这篇教材暂无可用音频，暂时无法训练。')}</p>}
      {(mediaError || !mediaURL) && <div className={styles.error} role="alert"><p>{mediaError||ui('本篇缺少音频。')} {ui('保留第')} {sentenceIndex+1} {ui('句，听力待练。阅读原文不记为听力完成。')}</p>
      <div className="coast-actions"><Link to={withBack('/lesson/'+materialID+'#sentence-'+sentenceIndex,location.pathname+location.search)}>{ui('学习本篇原文')}</Link>
      <Link to={backPath}>{ui('选择其他材料')}</Link></div><button className={styles.secondaryButton} type="button" onClick={() => { if(!mediaURL){setRetry(n=>n+1);return} setMediaError(''); mediaRef.current?.load() }}>{ui('重试音频')}</button></div>}
      {intensive && !mediaError && !!mediaURL && <div className={styles.playerTools}>
        <label>{ui('播放速度')} <select aria-label={ui('播放速度')} value={rate} onChange={(event) => { const next = Number(event.target.value); setRate(next); if (mediaRef.current) mediaRef.current.playbackRate = next }}>{[0.75, 1, 1.25].map((value) => <option key={value} value={value}>{value}×</option>)}</select></label>
        <button className={styles.secondaryButton} type="button" aria-pressed={looping} disabled={!aligned} onClick={() => { loopRef.current = !looping; setLooping(!looping); if (!looping && currentSentence) playSentence(currentSentence.index) }}>{ui('单句循环')}{looping ? ui('：开') : ui('：关')}</button>
        <button className={styles.secondaryButton} type="button" onClick={() => { stopSentenceLoop(); if (mediaRef.current) { mediaRef.current.currentTime = 0; void mediaRef.current.play().catch((error: unknown) => { if (shouldReportPlaybackError(error)) setMediaError('音频播放失败') }) } }}>{ui('播放整段')}</button>
      </div>}
    </section>}

    {(stage === 'blind' || stage === 'retest') && <section aria-label={ui('听力理解题')}>
      {baselineNeeded ? <div className={styles.empty}><h2>{ui('理解题已就绪')}</h2><p>{ui('先完成本轮首次盲听，再进行精听后的复测。')}</p><Button loading={busy} onClick={() => selectStep('blind')}>{ui('开始盲听理解')}</Button></div> : (trainingReady || result) ? <>
        <ListeningQuestions questions={questions} answers={exercise.answers[phase]} result={result} knowledgeLinks={knowledge?.questions} disabled={busy || !!review||!!mediaError||!mediaURL} onAnswer={chooseAnswer} />
        <div className={styles.actions}>{result
          ? (stage === 'blind' ? <Button loading={busy} onClick={() => selectStep('intensive')}>{ui('进入逐句精听')}</Button>
            : completed ? <Button onClick={() => selectStep('completed')}>{ui('查看训练结果')}</Button>
            : <Button disabled={!mediaURL || !!mediaError} loading={busy} onClick={() => { void finish() }}>{ui('完成训练，安排复习')}</Button>)
          : <Button disabled={!!review || !mediaURL || !!mediaError || !heard.has(-1) || !canSubmitAnswers(questions, exercise.answers[phase])} loading={busy} onClick={() => { void submit(phase) }}>{stage === 'blind' ? ui('提交理解题，进入精听') : ui('提交复测答案')}</Button>}</div>
      </> : <div className={styles.empty}><h2>{questions.length === 0 ? ui('这篇素材暂未配置理解题') : ui('这篇素材暂未具备完整训练条件')}</h2><p>{ui('可以逐句精听和收藏，音频、时间轴和理解题就绪后可进行完整测评。')}</p><Button loading={busy} disabled={stepAction('intensive') === 'locked'} onClick={() => selectStep('intensive')}>{ui('开始精听')}</Button></div>}
    </section>}

    {intensive && <section className={styles.intensivePanel} aria-label={ui('逐句精听')}>
      <div className={styles.sectionHeading}><h2>{ui('逐句突破')}</h2><span className={styles.muted}>{ui('已收藏')} {bookmarkCount} {ui('句')}</span></div>
      {!mediaError&&!!mediaURL&&blind?.results.filter(r=>!r.correct).map(r=><button className={styles.secondaryButton} key={r.question_id} onClick={()=>playSentence(r.evidence_sentence_index)}>{ui('重听错项 · 第')} {r.evidence_sentence_index+1} {ui('句')}</button>)}
      <PracticeKnowledgeLinks links={knowledge?.material} />
      <div className={styles.textToggles}><button type="button" aria-pressed={showJapanese} onClick={() => {setAided(true);setShowJapanese(!showJapanese)}}>{showJapanese ? ui('隐藏') : ui('显示')}{ui('日文')}</button><button type="button" aria-pressed={showChinese} onClick={() => setShowChinese(!showChinese)}>{showChinese ? ui('隐藏') : ui('显示')}{ui('中文')}</button></div>
      <div className={styles.sentences}>{lesson.sentences.map((sentence) => {
        const bounds = sentenceBounds(sentence)
        const selected = sentence.index === sentenceIndex
        const playback = sentencePlayback?.index === sentence.index ? sentencePlayback : null
        const japanese = sentence.tokens.map((token) => token.surface).join('')
        return <article key={sentence.index} id={`listening-sentence-${sentence.index}`} tabIndex={-1} className={selected ? styles.activeSentence : styles.sentence}>
          <div className={styles.sentenceHeader}><strong>{ui('第')} {sentence.index + 1} {ui('句')}</strong><FavoriteButton target={{ kind: 'listening_sentence', key: `${materialID}:${sentence.index}` }} /></div>
          {showJapanese ? <p lang="ja" className={styles.japanese} data-dictionary-text>{japanese}</p> : <p className={styles.hiddenText}>{ui('日文已隐藏，先试着听一遍')}</p>}
          {showChinese && <p className={styles.translation}>{sentence.chinese || ui('暂无中文译文')}</p>}
          {showJapanese && <PracticeKnowledgeLinks links={knowledge?.sentences?.[sentence.index]} />}
          <ListeningSentenceDictation key={session.progress.cycle} sentence={sentence} reference={japanese} hasMedia={!!mediaURL&&!mediaError} materialID={materialID} heard={heard.has(sentence.index)} aided={aided||showJapanese} slowed={slowed.has(sentence.index)}>
            <button type="button" hidden={!!mediaError||!mediaURL} disabled={!bounds || !mediaURL||!!mediaError} onClick={() => toggleSentencePlayback(sentence.index)}>
              {playback && !playback.slow ? playback.paused ? ui('继续播放') : ui('暂停这句') : ui('播放这句')}
            </button>
            <button type="button" hidden={!!mediaError||!mediaURL} disabled={!bounds || !mediaURL||!!mediaError} onClick={() => toggleSentencePlayback(sentence.index, true)}>
              {playback?.slow ? playback.paused ? ui('继续慢听') : ui('暂停慢听') : ui('0.75× 慢听')}
            </button>
            {showJapanese && japanese.trim() && <DictionaryButton text={japanese} />}
            {!bounds && <small>{ui('时间轴待补充，可使用整段音频')}</small>}
          </ListeningSentenceDictation>
        </article>
      })}</div>
      {blind && <div className={styles.baseline}><h3>{ui('首次理解：')}{blind.correct_count}/{blind.total} {ui('题')}</h3><ListeningQuestions questions={questions} answers={{}} result={blind} knowledgeLinks={knowledge?.questions} onAnswer={() => undefined} onEvidence={(index) => playSentence(index)} /></div>}
      {baselineNeeded && <p className={styles.muted}>{ui('补做本轮首次理解题后即可复测。')}</p>}
      {!trainingReady && <p className={styles.muted}>{unavailableHint}</p>}
      <div className={styles.actions}>{baselineNeeded ? <Button loading={busy} onClick={() => selectStep('blind')}>{ui('补做首次理解题')}</Button>
        : stepAction('retest') !== 'locked' ? <Button loading={busy} onClick={() => selectStep('retest')}>{retest ? ui('查看复测答案') : review ? ui('返回复测') : ui('关掉文本，开始复测')}</Button>
        : <Button loading={busy} variant="secondary" onClick={() => { void persist().then(() => navigate(backPath)).catch(() => undefined) }}>{ui('保存精听进度，返回素材库')}</Button>}</div>
    </section>}

    {stage === 'completed' && <section className={styles.resultPanel}>
      {completed && <p className={styles.eyebrow}>{ui('本轮训练已完成')}</p>}
      <h2>{completed ? ui('把听懂的内容留住') : ui('训练结果')}</h2>
      <div className={styles.scoreGrid}><Score label={ui('首次理解')} attempt={blind} /><Score label={ui('关文本复测')} attempt={retest} /><div><span>{ui('难句收藏')}</span><strong>{bookmarkCount}<small> {ui('句')}</small></strong></div></div>
      {completed && <p>{ui('下次复习：')}<strong>{formatDueDate(session.progress.due_at)}</strong>{ui('。复习时会重新盲听，再检查是否真正听懂。')}</p>}
      <p className={styles.muted}>{ui('本训练允许重听；首次结果指第一次作答。复测使用同一材料与题目，结果反映本篇掌握情况。')}{blind?.assisted || retest?.assisted ? ui('本轮使用过慢放辅助。') : ''}</p>
      {retest && <ListeningQuestions questions={questions} answers={{}} result={retest} knowledgeLinks={knowledge?.questions} onAnswer={() => undefined} />}
      {completed && nextStatus === 'empty' && <p className={styles.muted} role="status">{ui('当前范围暂无可开始的未练习素材。')}</p>}
      {completed && nextStatus === 'error' && <p className={styles.error} role="alert">{ui('暂时无法加载下一篇，请重试。')}</p>}
      <div className={styles.actions}>{completed ? <>
        <Button variant="secondary" loading={busy} disabled={nextStatus === 'loading'} onClick={() => { void restart() }}>{ui('再练一轮')}</Button>
        {nextStatus === 'empty' ? <Link className={styles.secondaryButton} to={backPath}>{ui('返回听力库')}</Link>
          : <Button disabled={busy} loading={nextStatus === 'loading'} onClick={() => { void openNextMaterial() }}>{nextStatus === 'error' ? ui('重试加载下一篇') : ui('下一篇未练习')}</Button>}
      </> : <Button disabled={!mediaURL || !!mediaError} loading={busy} onClick={() => { void finish() }}>{ui('完成训练，安排复习')}</Button>}</div>
    </section>}
    <footer className={styles.practiceFooter}><Link to={`/lesson/${lesson.id}`}> {ui('查看课文')}</Link>{lesson.shadowing_enabled && <Link to={`/lesson/${lesson.id}/shadowing`}>{ui('进入跟读练习')}</Link>}<span className={styles.muted}>{ui('听力训练与口语评分分别记录')}</span></footer>
  </div>
}

function Score({ label, attempt }: { label: string; attempt?: ListeningAttempt }) {
  const ui = useInterfaceText()

  return <div><span>{label}</span><strong>{attempt ? `${attempt.correct_count}/${attempt.total}` : '—'}<small> {ui('题')}</small></strong></div>
}
function message(error: unknown, fallback: string) { return error instanceof Error ? error.message : fallback }
