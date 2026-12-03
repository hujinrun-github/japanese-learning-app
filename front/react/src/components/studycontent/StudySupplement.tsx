import { Fragment, useRef, useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useLookup } from '@/pages/search/useLookup'
import { playReferenceAudio, stopCurrent } from '@/util/exampleAudio'
import styles from './StudySupplement.module.css'

interface Section {
  title: string
  lines?: string[]
  headers?: string[]
  rows?: string[][]
}

interface Example {
  japanese: string
  translations: string[]
  furigana?: { surface: string; reading?: string }[]
  audio_url?: string
}

interface StudyDetail {
  traits?: string[]
  aliases?: string[]
  sections?: Section[]
  examples?: Example[]
  translations?: Record<string, string[]>
  related?: { id: number; title: string; reading: string; example: string }[]
}

export function useStudySupplement(kind: 'word' | 'grammar', id: number | undefined) {
  const { result } = useLookup<StudyDetail>(id ? `/api/v1/japanese-study/`+kind+'/'+id : null)
  return result.status === 'ready' ? result.data : undefined
}

const comparable = (value: string) => value.normalize('NFKC').replace(/[\s。]+/g, '').toLowerCase()

export function StudySupplement({ detail, existing = [], links = true, examples = true, query }: {
  detail: StudyDetail | undefined
  existing?: string[]
  links?: boolean
  examples?: boolean
  query?: string | null
}) {
  const { t } = useTranslation()
  if (!detail) return null
  const excluded = new Set(existing.filter(Boolean).map(comparable))
  const sections = (detail.sections ?? []).map(section => ({
    ...section,
    lines: section.lines?.filter(line => !excluded.has(comparable(line))),
  })).filter(section => section.lines?.length || section.rows?.length)
  const forms = sections.find(section => section.rows?.length &&
    /活用|变形|接续|接続/.test([section.title, ...(section.headers ?? [])].join(' ')))
  const otherSections = sections.filter(section => section !== forms)
  const searched = query ? comparable(query) : ''
  const expandsForms = Boolean(searched && forms?.rows?.slice(4).some(row =>
    row.some(cell => comparable(cell).includes(searched))))
  const expandsNotes = Boolean(searched && otherSections.some(section =>
    [section.title, ...(section.lines ?? []), ...(section.rows?.flat() ?? [])]
      .some(text => comparable(text).includes(searched))))
  const hasDetails = Boolean(otherSections.length || detail.aliases?.length || detail.related?.length)
  const hasExamples = examples && Boolean(detail.examples?.length)
  if (!hasDetails && !hasExamples && !forms) return null

  return (
    <div className={styles.supplement}>
      {forms && <section className={styles.section}>
        <h3>{forms.title === '内容补充' ? t('studySupplement.forms') : forms.title}</h3>
        <StudyTable section={forms} rows={forms.rows?.slice(0, 4) ?? []} />
        {Boolean(forms.rows && forms.rows.length > 4) && <details className={styles.disclosure} open={expandsForms || undefined}>
          <summary>{t('studySupplement.moreForms')}</summary>
          <StudyTable section={forms} rows={forms.rows?.slice(4) ?? []} />
        </details>}
      </section>}
      {hasDetails && <details className={styles.disclosure} open={expandsNotes || undefined}>
        <summary>{t('studySupplement.title')}</summary>
        {Boolean(detail.aliases?.length) && <p>{t('studySupplement.aliases')} <span lang="ja">{detail.aliases?.join(' ／ ')}</span></p>}
        {Boolean(detail.related?.length) && (
          <section>
            <h3>{t('studySupplement.related')}</h3>
            <ul className={styles.related}>
              {detail.related?.map(item => (
                <li key={item.id}>
                  {links ? <Link lang="ja" to={"/search/words/"+item.id}>{item.title} · {item.reading}</Link>
                    : <span lang="ja">{item.title} · {item.reading}</span>}
                  <span lang="ja">{item.example}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {otherSections.map((section, index) => (
          <section key={index} className={styles.section}>
            <h3>{section.title}</h3>
            {section.lines?.map((line, lineIndex) => <p key={lineIndex}>{line}</p>)}
            {Boolean(section.rows?.length) && <StudyTable section={section} rows={section.rows ?? []} />}
          </section>
        ))}
      </details>}
      {hasExamples && <section className={styles.section}>
        <h3>{t('studySupplement.examples')}</h3>
        <ol className={styles.examples}><StudyExampleRows detail={detail} /></ol>
      </section>}
    </div>
  )
}

function StudyTable({ section, rows }: { section: Section; rows: string[][] }) {
  return <div className={styles.tableScroll}>
    <table aria-label={section.title}>
      <thead><tr>{section.headers?.map((header, index) => <th key={index} scope="col">{header}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => (
        <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
      ))}</tbody>
    </table>
  </div>
}

export function StudySyncStatus() {
  const { t, i18n } = useTranslation()
  const { result } = useLookup<{ synced_at: string | null }>('/api/v1/japanese-study/status')
  if (result.status !== 'ready' || !result.data.synced_at) return null
  const time = new Date(result.data.synced_at)
  return <p className={styles.syncStatus}><time dateTime={result.data.synced_at}>
    {t('studySupplement.syncedAt', { time: time.toLocaleString(i18n.language) })}
  </time></p>
}

export function StudyExampleRows({ detail }: { detail: StudyDetail | undefined }) {
  const { t } = useTranslation()
  const [playing, setPlaying] = useState<Example | null>(null)
  const [failed, setFailed] = useState<Example | null>(null)
  const active = useRef<object | null>(null)

  useEffect(() => () => {
    if (active.current) {
      active.current = null
      stopCurrent()
    }
  }, [detail])

  async function play(example: Example) {
    if (!example.audio_url) return
    if (playing === example) {
      active.current = null
      stopCurrent()
      setPlaying(null)
      return
    }
    const request = {}
    active.current = request
    setFailed(null)
    setPlaying(example)
    try {
      await playReferenceAudio(example.audio_url)
    } catch (error) {
      if (active.current === request) {
        console.warn('Could not play Japanese study example', error)
        setFailed(example)
      }
    } finally {
      if (active.current === request) {
        active.current = null
        setPlaying(null)
      }
    }
  }

  return (detail?.examples ?? []).map(example => (
    <li key={example.japanese} className={styles.example}>
      <div>
        <p className={styles.japanese} lang="ja" data-dictionary-text>
          {example.furigana?.length ? example.furigana.map((part, index) => part.reading
            ? <ruby key={index}>{part.surface}<rp>（</rp><rt>{part.reading}</rt><rp>）</rp></ruby>
            : <Fragment key={index}>{part.surface}</Fragment>) : example.japanese}
        </p>
        {example.translations.map(translation => <p key={translation} className={styles.translation}>{translation}</p>)}
        {failed === example && <p role="status">{t('studySupplement.audioError')}</p>}
      </div>
      {example.audio_url
        ? <button className={styles.audio} type="button" onClick={event => { event.stopPropagation(); void play(example) }}>
          {t(playing === example ? 'studySupplement.stop' : 'search.pronunciation')}
        </button>
        : <span className={styles.pending}>{t('studySupplement.audioPending')}</span>}
    </li>
  ))
}
