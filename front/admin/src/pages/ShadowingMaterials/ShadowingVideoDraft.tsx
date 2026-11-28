import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { adminFetch } from '@/api/client'
import styles from './ShadowingMaterials.module.css'

interface DraftSentence {
  japanese: string
  chinese: string
  start_ms: number
  end_ms: number
}

interface VideoDraft {
  video_object_id: number
  video_url: string
  media_duration_ms: number
  sentences: DraftSentence[]
  warning?: string
}

type Work = 'uploading' | 'generating' | 'publishing'
const workLabels: Record<Work, string> = {
  uploading: 'Uploading video…',
  generating: 'Generating timed subtitles…',
  publishing: 'Publishing lesson…',
}
const levels = ['N5', 'N4', 'N3', 'N2', 'N1']

export default function ShadowingVideoDraft({ onPublished }: { onPublished: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [subtitleFile, setSubtitleFile] = useState<File | null>(null)
  const [videoObjectId, setVideoObjectId] = useState('')
  const [title, setTitle] = useState('')
  const [level, setLevel] = useState('N5')
  const [draft, setDraft] = useState<VideoDraft | null>(null)
  const [work, setWork] = useState<Work | null>(null)
  const [error, setError] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [publishedID, setPublishedID] = useState<number | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  function selectVideo(selected: File | null) {
    setFile(selected)
    setDraft(null)
    setPublishedID(null)
    setError('')
    if (selected) setVideoObjectId('')
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (work) return
    setError('')
    setReviewError('')
    setPublishedID(null)
    setWork(file ? 'uploading' : 'generating')
    try {
      if (subtitleFile && subtitleFile.size > 2 * 1024 * 1024) throw new Error('Subtitles must be at most 2 MiB.')
      if (file && file.size > 200 * 1024 * 1024) throw new Error('Video must be at most 200 MiB.')
      const subtitles = await subtitleFile?.text()
      if (subtitleFile && !subtitles?.trim()) throw new Error('The subtitle file is empty.')
      let id = Number(videoObjectId)
      if (file) {
        const body = new FormData()
        body.append('file', file)
        const uploaded = await adminFetch<{ video_object_id: number }>('POST', '/shadowing/materials/videos', body)
        id = uploaded.video_object_id
        setVideoObjectId(String(id))
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
      }
      setWork('generating')
      const generated = await adminFetch<VideoDraft>('POST', '/shadowing/materials/video-drafts', {
        video_object_id: id,
        subtitles,
      })
      setDraft(generated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate the draft.')
    } finally {
      setWork(null)
    }
  }

  function updateSentence(index: number, patch: Partial<DraftSentence>) {
    setDraft(current => current && {
      ...current,
      sentences: current.sentences.map((sentence, i) => i === index ? { ...sentence, ...patch } : sentence),
    })
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || work || publishedID) return
    setWork('publishing')
    setReviewError('')
    try {
      const { lesson_id } = await adminFetch<{ lesson_id: number }>('POST', '/shadowing/materials/publish', {
        title: title.trim(),
        jlpt_level: level,
        video_object_id: draft.video_object_id,
        sentences: draft.sentences,
      })
      setPublishedID(lesson_id)
      onPublished()
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Could not publish the lesson.')
    } finally {
      setWork(null)
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="video-draft-title" aria-busy={!!work}>
      <h3 id="video-draft-title" className={styles.panelTitle}>Create a shadowing lesson from video</h3>
      <form onSubmit={generate} className={styles.draftForm}>
        <fieldset disabled={!!work} className={styles.draftGrid}>
          <label>Video file
            <input ref={fileInput} type="file" accept="video/*" onChange={event => selectVideo(event.currentTarget.files?.[0] ?? null)} />
          </label>
          <label>Uploaded video ID
            <input type="number" min={1} step={1} disabled={!!file} value={videoObjectId} onChange={event => {
              setVideoObjectId(event.currentTarget.value)
              setDraft(null)
              setPublishedID(null)
              setError('')
            }} />
          </label>
          <label>Subtitles (optional)
            <input type="file" accept=".srt,.vtt" onChange={event => setSubtitleFile(event.currentTarget.files?.[0] ?? null)} />
          </label>
        </fieldset>
        <p className={styles.hint}>Choose a video up to 200 MiB with an audio track up to 10 minutes. Supply SRT or VTT to use your own timestamps.</p>
        <div className={styles.draftActions}>
          <button className="adm-btn" disabled={!!work || (!file && !videoObjectId)}>
            {file ? 'Upload and generate draft' : 'Generate draft'}
          </button>
        </div>
      </form>
      {work && <p role="status" className="adm-loading">{workLabels[work]}</p>}
      {error && <p role="alert" className="adm-error">{error}</p>}
      {draft && (
        <form onSubmit={publish} className={styles.draftForm}>
          <h4 className={styles.panelTitle}>Review and publish</h4>
          <video key={draft.video_object_id} ref={video} className={styles.videoPreview} src={draft.video_url}
            controls playsInline preload="metadata" aria-label="Uploaded video preview"
            onError={() => setReviewError('The video could not be played in this browser. Check the format and video storage.')} />
          {draft.warning && <p className="adm-error">{draft.warning}</p>}
          <fieldset disabled={!!work || !!publishedID} className={styles.draftForm}>
            <div className={styles.draftGrid}>
              <label>Lesson title
                <input required maxLength={200} value={title} onChange={event => setTitle(event.currentTarget.value)} />
              </label>
              <label>JLPT level
                <select value={level} onChange={event => setLevel(event.currentTarget.value)}>
                  {levels.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            </div>
            <div className={styles.segmentList}>
              {draft.sentences.map((sentence, index) => (
                <fieldset className={styles.segment} key={index}>
                  <legend>Segment {index + 1}</legend>
                  <div className={styles.draftGrid}>
                    <label>
                      <span id={`draft-japanese-${index}`}>Japanese</span>
                      <textarea aria-labelledby={`draft-japanese-${index}`} required maxLength={1000} rows={2} value={sentence.japanese}
                        onChange={event => updateSentence(index, { japanese: event.currentTarget.value })} />
                    </label>
                    <label>
                      <span id={`draft-chinese-${index}`}>Chinese translation</span>
                      <textarea aria-labelledby={`draft-chinese-${index}`} required maxLength={1000} rows={2} value={sentence.chinese}
                        onChange={event => updateSentence(index, { chinese: event.currentTarget.value })} />
                    </label>
                  </div>
                  <div className={styles.segmentTiming}>
                    <label>Start (ms)
                      <input type="number" min={0} max={draft.media_duration_ms - 1} required
                        value={Number.isFinite(sentence.start_ms) ? sentence.start_ms : ''}
                        onChange={event => updateSentence(index, { start_ms: event.currentTarget.valueAsNumber })} />
                    </label>
                    <label>End (ms)
                      <input type="number" min={1} max={draft.media_duration_ms} required
                        value={Number.isFinite(sentence.end_ms) ? sentence.end_ms : ''}
                        onChange={event => updateSentence(index, { end_ms: event.currentTarget.valueAsNumber })} />
                    </label>
                    <button className="adm-btnOutline" type="button" disabled={!Number.isFinite(sentence.start_ms)} onClick={() => {
                      if (video.current) video.current.currentTime = sentence.start_ms / 1000
                    }}>Seek to segment {index + 1}</button>
                  </div>
                </fieldset>
              ))}
            </div>
            {reviewError && <p role="alert" className="adm-error">{reviewError}</p>}
            <div className={styles.draftActions}>
              <button className="adm-btn">Publish shadowing lesson</button>
            </div>
          </fieldset>
          {publishedID && <p role="status" className="adm-success">Shadowing lesson #{publishedID} published. It is now available in the learner app.</p>}
        </form>
      )}
    </section>
  )
}
