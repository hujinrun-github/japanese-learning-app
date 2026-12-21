import {useInterfaceText} from '@/i18n/interfaceText'
import {Recall,useWork} from '../study/Practice'
import { FavoriteButton } from '@/pages/favorites/FavoriteButton'
import { useState, useEffect, useReducer, useRef } from 'react'
import { Link,useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { DailyPracticeProgress } from '@/components/ui/DailyPracticeProgress'
import { useDailyPracticeProgress } from '@/hooks/useDailyPracticeProgress'
import { Spinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { useWavRecorder } from '@/hooks/useWavRecorder'
import { useSpeakingPlayback } from '@/hooks/useSpeakingPlayback'
import { APIError } from '@/api/client'
import { evaluateSpeaking } from '@/api/speaking'
import { ScoreCard } from '@/pages/shadowing/ScoreCard'
import { initialEvaluationState, speakingEvaluationReducer } from './speakingEvaluation'
import { SpeakingText } from './SpeakingText'
import { RemotePracticeKnowledgeLinks } from '@/pages/search/PracticeKnowledgeLinks'
import { PronunciationFeedback } from './PronunciationFeedback'
import { splitSpeakingSentences, type SpeakingSentence } from '@/util/speakingPlayback'
import { toFuriganaTokens } from '@/util/furigana'
import { getSpeakingReferenceURL, stopCurrent } from '@/util/exampleAudio'
import type { SpeakingRecord, SpeakingMaterial, FuriganaToken, JLPTLevel } from '@/types/api'
import { ErrataButton } from '@/components/ui/ErrataButton'
import styles from './SpeakingPage.module.css'

type PracticeType = 'shadow' | 'free'
type PracticeStatus = 'all' | 'unpracticed' | 'practiced'

const LEVELS: JLPTLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1']
const FILTER_OPTIONS: { key: PracticeType | ''; labelKey: string }[] = [
  { key: '', labelKey: 'speaking.filter.all' },
  { key: 'shadow', labelKey: 'speaking.filter.shadow' },
  { key: 'free', labelKey: 'speaking.filter.free' },
]
const STATUS_FILTER_OPTIONS: { key: PracticeStatus; labelKey: string }[] = [
  { key: 'all', labelKey: 'speaking.filter.all' },
  { key: 'unpracticed', labelKey: 'speaking.filter.unpracticed' },
  { key: 'practiced', labelKey: 'speaking.practiced' },
]

export function SpeakingPage() {
  const ui = useInterfaceText()

  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const materialID = searchParams.get('material_id')
  const work=useWork(materialID?'speaking:'+materialID+':voice':'')
  const hidden=work.w?.Step==='revise'
  const [favoriteMaterialError, setFavoriteMaterialError] = useState(false)
  const { progress, refreshProgress } = useDailyPracticeProgress('speaking')

  // material list state
  const [activeType, setActiveType] = useState<PracticeType | ''>('')
  const [activeLevel, setActiveLevel] = useState<JLPTLevel>('N5')
  const [activeStatus, setActiveStatus] = useState<PracticeStatus>('all')
  const [materials, setMaterials] = useState<SpeakingMaterial[]>([])
  const [materialsLoading, setMaterialsLoading] = useState(false)
  const [materialsError, setMaterialsError] = useState('')
  const [selectedMaterial, setSelectedMaterial] = useState<SpeakingMaterial | null>(null)
  const [practiceMaterials, setPracticeMaterials] = useState<SpeakingMaterial[]>([])

  // practice state
  const [furiganaLines, setFuriganaLines] = useState<FuriganaToken[][]>([])
  const [practiceLines, setPracticeLines] = useState<string[]>([])
  const [practiceSentences, setPracticeSentences] = useState<SpeakingSentence[]>([])
  const [referenceError, setReferenceError] = useState('')
  const [selfRating, setSelfRating] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [records, setRecords] = useState<SpeakingRecord[]>([])
  const [recordsLoading, setRecordsLoading] = useState(true)
  const [recordsError, setRecordsError] = useState(false)
  const [submissionError, setSubmissionError] = useState(false)
  const [historyExpanded, setHistoryExpanded] = useState(false)
  const [evaluationState, dispatchEvaluation] = useReducer(speakingEvaluationReducer, initialEvaluationState)
  const { result: evaluation, evaluating, error: evaluationError } = evaluationState
  const evaluationRequest = useRef<AbortController | null>(null)
  const requestID = useRef(0)
  const activeMaterialID = useRef<number | null>(null)
  const referenceRequestID = useRef(0)
  const recorder = useWavRecorder()
  const referencePlayback = useSpeakingPlayback()

  function stopReferencePlayback() {
    ++referenceRequestID.current
    referencePlayback.stop()
  }

  function resetEvaluation(materialID: number | null) {
    evaluationRequest.current?.abort()
    evaluationRequest.current = null
    activeMaterialID.current = materialID
    dispatchEvaluation({ type: 'reset', materialID, requestID: ++requestID.current })
  }

  useEffect(() => () => {
    ++requestID.current
    evaluationRequest.current?.abort()
    stopCurrent()
  }, [])

  // fetch materials on filter change
  useEffect(() => {
    fetchMaterials()
  }, [activeType, activeLevel])

  async function fetchMaterials() {
    setMaterialsLoading(true)
    setMaterialsError('')
    try {
      const params = new URLSearchParams()
      if (activeType) params.set('type', activeType)
      if (activeLevel) params.set('level', activeLevel)
      const data = await apiFetch<SpeakingMaterial[]>(
        'GET',
        `/api/v1/speaking/materials?${params.toString()}`,
      )
      setMaterials(data ?? [])
    } catch (err) {
      setMaterialsError(err instanceof Error ? err.message : 'Failed to load materials')
    } finally {
      setMaterialsLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    apiFetch<SpeakingRecord[]>('GET', '/api/v1/speaking/records', undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setRecords((current) => {
          const savedIds = new Set(current.map((record) => record.id))
          return [...current, ...(data ?? []).filter((record) => !savedIds.has(record.id))]
        })
        setRecordsError(false)
      })
      .catch(() => {
        if (!controller.signal.aborted) setRecordsError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setRecordsLoading(false)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!materialID) return
    const controller = new AbortController()
    setFavoriteMaterialError(false)
    apiFetch<SpeakingMaterial>('GET', `/api/v1/speaking/materials/${encodeURIComponent(materialID)}`, undefined, controller.signal)
      .then(material => {
        if (controller.signal.aborted) return
        setPracticeMaterials(current=>current.some(x=>x.id===material.id)?current:[material])
        void handleSelectMaterial(material)
      })
      .catch(() => { if (!controller.signal.aborted) setFavoriteMaterialError(true) })
    return () => controller.abort()
  }, [materialID])

  const practicedMaterials = new Set(records.map((record) => record.material_id))
  const filteredMaterials = materials.filter((material) =>
    activeStatus === 'all' || practicedMaterials.has(material.id) === (activeStatus === 'practiced'),
  )
  // Keep this session's order when saving removes the current item from "unpracticed".
  const selectedMaterialIndex = practiceMaterials.findIndex((material) => material.id === selectedMaterial?.id)
  const nextMaterial = selectedMaterialIndex >= 0 ? practiceMaterials[selectedMaterialIndex + 1] : undefined

  function handleNextMaterial() {
    if (!nextMaterial || submitting) return
    setSearchParams({...Object.fromEntries(searchParams),material_id:String(nextMaterial.id)})
  }

  // select material and enter practice mode
  async function handleSelectMaterial(m: SpeakingMaterial) {
    resetEvaluation(m.id)
    recorder.reset()
    stopReferencePlayback()
    stopCurrent()
    setReferenceError('')
    setSelectedMaterial(m)
    setSubmitted(false)
    setSelfRating(0)
    setSubmissionError(false)
    setHistoryExpanded(false)
    const selectionID = requestID.current
    setFuriganaLines([])
    const sentences = splitSpeakingSentences(m.text)
    const lines = sentences.map((sentence) => sentence.text)
    setPracticeSentences(sentences)
    setPracticeLines(lines)
    try {
      const tokens = await Promise.all(lines.map(toFuriganaTokens))
      if (requestID.current === selectionID) setFuriganaLines(tokens)
    } catch {
      if (requestID.current !== selectionID) return
      setFuriganaLines([])
    }
  }

  function handleBackToList() {
    if (materialID) {
      const params = new URLSearchParams(searchParams)
      params.delete('material_id')
      setSearchParams(params, { replace: true })
    }
    resetEvaluation(null)
    recorder.reset()
    stopReferencePlayback()
    stopCurrent()
    setReferenceError('')
    setSelectedMaterial(null)
    setPracticeMaterials([])
    setFuriganaLines([])
    setPracticeLines([])
    setPracticeSentences([])
    setSubmitted(false)
  }

  async function handlePlayTTS(sentenceIndex?: number) {
    if (!selectedMaterial || recorder.isRecording) return
    const materialID = selectedMaterial.id
    const id = requestID.current
    const playbackID = ++referenceRequestID.current
    setReferenceError('')
    try {
      const url = await getSpeakingReferenceURL(selectedMaterial.text, selectedMaterial.audio_url)
      if (activeMaterialID.current !== materialID || requestID.current !== id || referenceRequestID.current !== playbackID) return
      await referencePlayback.play(url, practiceLines, sentenceIndex)
    } catch {
      if (activeMaterialID.current === materialID && requestID.current === id && referenceRequestID.current === playbackID) setReferenceError(t('speaking.practice.noReference'))
    }
  }

  async function handleStartRecording() {
    if (!selectedMaterial || submitting) return
    resetEvaluation(selectedMaterial.id)
    stopReferencePlayback()
    stopCurrent()
    setReferenceError('')
    setSubmitted(false)
    setSubmissionError(false)
    setSelfRating(0)
    try { await recorder.start() } catch { /* Recorder displays capture errors. */ }
  }

  async function handleStopRecording() {
    try {await recorder.stop()} catch {setSubmissionError(true)}
  }

  async function sendForEvaluation(){
    const recording=recorder.recording
    if(!recording||evaluating||recorder.isRecording)return
    const materialID = activeMaterialID.current
    const id = requestID.current
    if (materialID === null) return
    dispatchEvaluation({ type: 'start', materialID, requestID: id })
    const controller = new AbortController()
    evaluationRequest.current = controller
    try {
      if (controller.signal.aborted || id !== requestID.current) return
      const result = await evaluateSpeaking({ audio: recording.blob, material_id: materialID }, controller.signal)
      dispatchEvaluation({ type: 'success', materialID, requestID: id, result })
    } catch (err) {
      if (controller.signal.aborted || id !== requestID.current) return
      dispatchEvaluation({
        type: 'failure', materialID, requestID: id,
        error: err instanceof APIError && err.code === 'ERR_SPEAKING_REFERENCE_MISSING'
          ? t('speaking.practice.noReference') : t('speaking.practice.evalError'),
      })
    } finally {
      dispatchEvaluation({ type: 'finish', materialID, requestID: id })
      if (evaluationRequest.current === controller) evaluationRequest.current = null
    }
  }

  const autoScore = evaluation?.status === 'scoreable' && typeof evaluation.overall_score === 'number'
    ? evaluation.overall_score
    : null
  const effectiveScore = autoScore ?? selfRating * 20

  // submit practice with the automatic score, falling back to self rating
  async function handleSubmit() {
    if (!selectedMaterial || (autoScore === null && selfRating === 0) || submitting || evaluating || recorder.isRecording) return
    setSubmitting(true)
    setSubmissionError(false)
    try {
      const record = await apiFetch<SpeakingRecord>('POST', '/api/v1/speaking/practice', {
        type: selectedMaterial.type,
        material_id: selectedMaterial.id,
        score: effectiveScore,
      })
      setRecords((current) => [record, ...current.filter((item) => item.id !== record.id)])
      setSubmitted(true)
      await work.act('answer',autoScore===null?'自评 '+selfRating+' / 5':'原口语评测 '+effectiveScore)
      refreshProgress()
    } catch {
      setSubmissionError(true)
    } finally {
      setSubmitting(false)
    }
  }

  function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString()
  }

  // ==== view: material list ====

  if(materialID&&String(selectedMaterial?.id)!==materialID)return favoriteMaterialError?<div role="alert">{ui('指定口语材料无法加载。')}<button onClick={()=>location.reload()}>{ui('重试')}</button></div>:<p role="status">{ui('正在读取原材料…')}</p>
  if (!selectedMaterial||!materialID) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>{t('speaking.title')}</h1>
        {materialID && favoriteMaterialError && <p role="alert">{t('favorites.unavailable')}</p>}
        <DailyPracticeProgress progress={progress} />

        {/* filter bar: type toggles */}
        <div className={styles.filterBar}>
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              className={`${styles.filterBtn} ${activeType === opt.key ? styles.filterBtnActive : ''}`}
              onClick={() => setActiveType(opt.key)}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>

        <div className={styles.filterBar} role="group" aria-label={t('speaking.filter.status')}>
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`${styles.filterBtn} ${activeStatus === opt.key ? styles.filterBtnActive : ''}`}
              aria-pressed={activeStatus === opt.key}
              disabled={opt.key !== 'all' && (recordsLoading || recordsError)}
              onClick={() => setActiveStatus(opt.key)}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>

        {/* level tabs */}
        <div className={styles.levelTabs}>
          {LEVELS.map((lvl) => (
            <button
              key={lvl}
              className={`${styles.levelTab} ${activeLevel === lvl ? styles.levelTabActive : ''}`}
              onClick={() => setActiveLevel(lvl)}
            >
              {lvl}
            </button>
          ))}
        </div>

        {/* material list */}
        {recordsError && <p className={styles.errorMsg} role="alert">{t('speaking.historyError')}</p>}
        {materialsError && <p className={styles.errorMsg}>{materialsError}</p>}

        {materialsLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '40px' }}>
            <Spinner size="lg" />
          </div>
        ) : filteredMaterials.length === 0 ? (
          <EmptyState title={t('speaking.materials.empty')} description="" />
        ) : (
          <div className={styles.materialList}>
            {filteredMaterials.map((m) => (
              <button
                key={m.id}
                type="button"
                className={styles.materialCard}
                onClick={() => {
                  setPracticeMaterials(filteredMaterials)
                  setSearchParams({...Object.fromEntries(searchParams),material_id:String(m.id)})
                }}
              >
                <span className={styles.cardHeader}>
                  <span className={styles.cardTitle}>{m.title}</span>
                  <span className={`${styles.typeTag} ${m.type === 'shadow' ? styles.typeShadow : styles.typeFree}`}>
                    {m.type === 'shadow' ? t('speaking.materials.shadowLabel') : t('speaking.materials.freeLabel')}
                  </span>
                </span>
                <span className={styles.cardPreview}>{m.text.slice(0, 80)}{m.text.length > 80 ? '…' : ''}</span>
                <span className={styles.cardFooter}>
                  <span className={styles.levelBadge}>{m.jlpt_level}</span>
                  {practicedMaterials.has(m.id) && <span className={styles.practiced}>{t('speaking.practiced')}</span>}
                  <span className={styles.cardArrow} aria-hidden="true">→</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  // ==== view: practice mode ====

  return (
    <div className={styles.page}>
      <div className={styles.practiceNav}>
        <button type="button" className={styles.backBtn} onClick={handleBackToList} disabled={submitting}>
          {t('speaking.practice.back')}
        </button>
        {selectedMaterialIndex >= 0 && (
          <span className={styles.materialPosition} aria-live="polite">
            {t('speaking.practice.position', { current: selectedMaterialIndex + 1, total: practiceMaterials.length })}
          </span>
        )}
        <button type="button" className={styles.nextBtn} onClick={handleNextMaterial} disabled={!nextMaterial || submitting}>
          {t(nextMaterial ? 'speaking.practice.next' : 'speaking.practice.lastMaterial')}
        </button>
      </div>

      {/* practice header */}
      <div className={styles.practiceHeader}>
        <h1 className={styles.practiceTitle}>{selectedMaterial.title}</h1>
        <FavoriteButton target={{ kind: 'speaking', key: String(selectedMaterial.id) }} />
        <ErrataButton module="speaking" itemKey={String(selectedMaterial.id)} label={selectedMaterial.title} />
        <span className={`${styles.typeTag} ${selectedMaterial.type === 'shadow' ? styles.typeShadow : styles.typeFree}`}>
          {selectedMaterial.type === 'shadow' ? t('speaking.materials.shadowLabel') : t('speaking.materials.freeLabel')}
        </span>
      </div>

      <DailyPracticeProgress progress={progress} />

      <div className="coast-actions"><strong>{hidden?ui('2 / 2　脱稿回应'):ui('1 / 2　听示范，逐句跟读')}</strong>
      {!work.done&&<button className="coast-primary" disabled={recorder.isRecording||work.busy} onClick={()=>{stopReferencePlayback();resetEvaluation(selectedMaterial.id);recorder.reset();setSelfRating(0);void work.act(hidden?'aid':'revise',hidden?'看稿':'跟读后脱稿')}}>{hidden?ui('查看提示'):ui('遮住原文，脱稿说')}</button>}</div>
      {hidden&&<p>{ui('试着用自己的话复述，检查信息和停顿。')}{work.w?.Aid&&selectedMaterial.text}</p>}
      <div hidden={hidden}><RemotePracticeKnowledgeLinks path={`/api/v1/speaking/materials/${selectedMaterial.id}/knowledge-links`} />
      <p className={styles.playbackHint}>{t('speaking.practice.sentenceHint')}</p>
      <SpeakingText lines={practiceLines} annotations={furiganaLines}
        offsets={practiceSentences.map((sentence) => sentence.start)} pronunciation={evaluation?.pronunciation}
        activeSentenceIndex={referencePlayback.activeSentenceIndex}
        onPlaySentence={(index) => { void handlePlayTTS(index) }} playDisabled={recorder.isRecording} /></div>

      {/* toolbar */}
      <div className={styles.toolbar}>
        <button type="button" className={styles.toolBtn} disabled={recorder.isRecording}
          onClick={() => { if (referencePlayback.isPlaying) stopReferencePlayback(); else void handlePlayTTS() }}>
          {t(referencePlayback.isPlaying ? 'speaking.practice.stopRef' : 'speaking.practice.playRef')}
        </button>

        {/* recording */}
        {recorder.isRecording ? (
          <button className={`${styles.toolBtn} ${styles.toolBtnDanger}`} onClick={handleStopRecording} disabled={evaluating}>
            <span className={styles.recordingIndicator} />{t('speaking.practice.stopRecord')}
          </button>
        ) : (
          <button
            className={styles.toolBtn}
            onClick={handleStartRecording}
            disabled={submitting || (evaluating && !recorder.recording)}
          >
            {recorder.recording ? t('speaking.practice.reRecord') : t('speaking.practice.startRecord')}
          </button>
        )}
      </div>

      {referenceError && <p className={styles.errorMsg} role="alert">{referenceError}</p>}

      {/* playback */}
      {recorder.recording && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <p style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>
            {t('speaking.practice.playback')}
          </p>
          <div className="coast-actions"><button disabled={evaluating||submitted} onClick={()=>void sendForEvaluation()}>{ui('发送录音评分')}</button><button onClick={()=>{recorder.reset();resetEvaluation(selectedMaterial.id)}}>{ui('删除录音')}</button></div><audio controls src={recorder.recording.url} style={{ width: '100%' }} />
        </div>
      )}

      {recorder.error && (
        <p style={{ color: 'var(--color-error)', fontSize: 'var(--font-size-sm)', marginTop: 'var(--space-2)' }}>
          {recorder.error}
        </p>
      )}

      <p className={styles.scoringHint}>{ui('录音可在本机回放和删除，选择发送后才上传评分。没有麦克风也可自评。')}</p>
      {evaluating && <p className={styles.errorMsg} role="status">{t('speaking.practice.scoring')}</p>}
      {evaluationError && <p className={styles.errorMsg} role="alert">{evaluationError}</p>}
      <PronunciationFeedback result={evaluation?.pronunciation} recognizedText={evaluation?.recognized_text ?? ''} />
      <ScoreCard result={evaluation} />

      {/* self rating */}
      <div className={styles.ratingSection}>
        <p className={styles.ratingLabel}>{t('speaking.practice.selfRate')}</p>
        {autoScore !== null && <p className={styles.autoScoreNote}>{t('speaking.practice.autoScoreUsed')}</p>}
        <div className={styles.stars}>
          {[1, 2, 3, 4, 5].map((i) => (
            <button
              key={i}
              className={`${styles.star} ${i <= selfRating ? styles.starActive : ''}`}
              aria-label={'自评 '+i+' 星'} onClick={() => setSelfRating(i)}
            >
              {i <= selfRating ? '★' : '☆'}
            </button>
          ))}
        </div>
      </div>

      {work.done&&<Recall w={work.w} again={()=>{setSubmitted(false);setSelfRating(0);recorder.reset();void work.act('retry')}}/>}
      {/* submit */}
      <button
        className={styles.submitBtn}
        onClick={handleSubmit}
        disabled={!!work.store&&!hidden||(autoScore === null && selfRating === 0) || submitting || submitted || evaluating || recorder.isRecording}
      >
        {submitting ? <Spinner size="sm" /> : t('speaking.practice.submit')}
      </button>

      {submissionError && <p className={styles.errorMsg} role="alert">{t('speaking.saveError')}</p>}
      {submitted && (
        <p className={styles.successMsg}>{t('speaking.practice.submitSuccess')}</p>
      )}

      {/* history */}
      <div className={styles.historySection}>
        <button
          className={styles.historyToggle}
          aria-expanded={historyExpanded}
          onClick={() => setHistoryExpanded((expanded) => !expanded)}
        >
          {t('speaking.records.title')} {historyExpanded ? '▲' : '▼'}
        </button>

        {historyExpanded && (
          recordsLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '20px' }}>
              <Spinner size="sm" />
            </div>
          ) : recordsError && records.length === 0 ? (
            <p className={styles.errorMsg} role="alert">{t('speaking.historyError')}</p>
          ) : records.length === 0 ? (
            <EmptyState title={t('speaking.records.empty')} description="" />
          ) : (
            <div className={styles.recordList}>
              {records.map((rec) => (
                <div key={rec.id} className={styles.recordItem}>
                  <span className={styles.recordDate}>{formatDate(rec.practiced_at)}</span>
                  <span className={styles.scoreBadge}>
                    {ui('原练习记录')} {rec.score}
                  </span>
                  <Link to={'/speaking?material_id='+rec.material_id}>{ui('重回材料')}</Link>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  )
}
