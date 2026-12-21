import {useInterfaceText} from '@/i18n/interfaceText'
import {useLookup} from '../search/useLookup'
import { DailyPracticeProgress } from '@/components/ui/DailyPracticeProgress'
import { useDailyPracticeProgress } from '@/hooks/useDailyPracticeProgress'
import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { Spinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { Badge } from '@/components/ui/Badge'
import type { TranslationSource } from '@/types/api'
import styles from './TranslationListPage.module.css'

export function TranslationListPage({choose=false}:{choose?:boolean}={}) {
  const ui = useInterfaceText()

  const { t } = useTranslation()
  const { progress } = useDailyPracticeProgress('translation')
  const navigate = useNavigate()
  const {result:daily}=useLookup<{id:number}[]>('/api/v1/translation/queue')
  const [sources, setSources] = useState<TranslationSource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showImport, setShowImport] = useState(choose)
  const [importTab, setImportTab] = useState<'paste' | 'url'>('paste')
  const [pasteContent, setPasteContent] = useState('')
  const [pasteTitle, setPasteTitle] = useState('')
  const [importURL, setImportURL] = useState('')
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState<number | null>(null)

  useEffect(() => { fetchSources() }, [])

  async function fetchSources() {
    setLoading(true)
    setError('')
    try {
      const data = await apiFetch<TranslationSource[]>('GET', '/api/v1/translation/sources')
      setSources(data ?? [])
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sources')
    } finally {
      setLoading(false)
    }
  }

  async function handlePasteImport() {
    if (!pasteContent.trim()) return
    setImporting(true)
    try {
      await apiFetch('POST', '/api/v1/translation/sources', {
        title: pasteTitle || 'Manual Import',
        source_type: 'manual',
        content: pasteContent,
      })
      setPasteContent('')
      setPasteTitle('')
      setShowImport(false)
      fetchSources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  async function handleURLImport() {
    if (!importURL.trim()) return
    setImporting(true)
    try {
      await apiFetch('POST', '/api/v1/translation/sources/import', { url: importURL })
      setImportURL('')
      setShowImport(false)
      fetchSources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  async function handleDelete(id: number) {
    if (!confirm('确定删除这个素材及其所有句子吗？')) return
    setDeleting(id)
    try {
      await apiFetch('DELETE', `/api/v1/translation/sources/${id}`)
      fetchSources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{t('nav.translation')}</h1>
      <div className={styles.progressRow}>
        <DailyPracticeProgress progress={progress} />
        <Link className={styles.settingsLink} to="/settings">{t('translation.levelSettings')}</Link>
      </div>

      {!choose&&<div className={styles.cardRow}>
        {daily.status==='ready'&&!!daily.data?.length&&
        <button className={styles.mainCard} onClick={() => navigate('/translation/practice?mode=daily')}>
          <span>{daily.data.length} {ui('题')}</span>
          <span className={styles.cardLabel}>{t('translation.dailyPractice')}</span>
        </button>}
        <button className={styles.mainCard} onClick={() => {setShowImport(!sources.length);document.getElementById('translation-sources')?.scrollIntoView({block:'center'})}}>

          <span className={styles.cardLabel}>{ui('自由练习')}</span>
        </button>
      </div>}

      {error && <p role="alert" className={styles.error}>{error} <button onClick={fetchSources}>{ui('重试')}</button></p>}

      <h2 id="translation-sources">{ui('选择翻译来源')}</h2>
      {loading ? (
        <div className={styles.center}><Spinner size="lg" /></div>
      ) : sources.length === 0 ? (
        <EmptyState title={ui('还没有翻译素材')} description={ui('粘贴日文或中文，导入后可选句练习。')} />
      ) : (
        <div className={styles.sourceList}>
          {sources.map(s => (
            <article key={s.id} className={styles.sourceCard}>
              <Link to={`/translation/practice?mode=free&source_id=${s.id}`} className={styles.sourceLink}>
                <div className={styles.sourceHeader}>
                  <span className={styles.sourceTitle}>{s.title}</span>
                  <div className={styles.levelTags}>
                    {s.jlpt_levels?.length ? s.jlpt_levels.map(level => <Badge key={level} level={level} size="sm" />)
                      : <span className={styles.ungraded}>{t('translation.ungraded')}</span>}
                  </div>
                </div>
                {s.raw_content.trim() && (
                  <p className={styles.sourcePreview}>{s.raw_content.slice(0, 100)}{s.raw_content.length > 100 ? '…' : ''}</p>
                )}
              </Link>
              <button
                className={styles.deleteBtn}
                onClick={() => { void handleDelete(s.id) }}
                disabled={deleting === s.id}
                title={ui('删除素材')}
                aria-label={`删除素材 ${s.title}`}
              >
                {deleting === s.id ? '…' : t('common.delete')}
              </button>
            </article>
          ))}
        </div>
      )}

      <button className={styles.importBtn} onClick={() => setShowImport(!showImport)}>
        {ui('+ 导入新素材')}
      </button>

      {showImport && (
        <div className={styles.importDialog}>
          <div className={styles.importTabs}>
            <button
              className={`${styles.importTab} ${importTab === 'paste' ? styles.importTabActive : ''}`}
              onClick={() => setImportTab('paste')}
            >
              {ui('粘贴文本')}
            </button>
            <button
              className={`${styles.importTab} ${importTab === 'url' ? styles.importTabActive : ''}`}
              onClick={() => setImportTab('url')}
            >
              {ui('输入 URL')}
            </button>
          </div>

          {importTab === 'paste' ? (
            <div className={styles.importForm}><p>{ui('导入的原文会加入共享题库，请勿粘贴私人信息。你的译文和草稿仅自己可见。')}</p>
              <input
                className={styles.importInput}
                placeholder={ui('素材标题（可选）')}
                value={pasteTitle}
                onChange={e => setPasteTitle(e.target.value)}
              />
              <textarea
                className={styles.importTextarea}
                placeholder={ui('粘贴日语或中文文本…')}
                value={pasteContent}
                onChange={e => setPasteContent(e.target.value)}
                rows={8}
              />
              <button className={styles.submitBtn} onClick={handlePasteImport} disabled={importing || !pasteContent.trim()}>
                {importing ? <Spinner size="sm" /> : ui('导入')}
              </button>
            </div>
          ) : (
            <div className={styles.importForm}>
              <input
                className={styles.importInput}
                placeholder="https://…"
                value={importURL}
                onChange={e => setImportURL(e.target.value)}
              />
              <button className={styles.submitBtn} onClick={handleURLImport} disabled={importing || !importURL.trim()}>
                {importing ? <Spinner size="sm" /> : ui('抓取并导入')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
