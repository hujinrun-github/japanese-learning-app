import { useEffect, useState } from 'react'
import { adminFetch } from '@/api/client'
import ErrataContentEditor from './ErrataContentEditor'
import styles from './Errata.module.css'

type Status = 'pending' | 'resolved'

type Report = {
  id: number
  user_id: number
  module: string
  item_key: string
  item_label: string
  category: string
  description: string
  status: Status
  created_at: string
}

type ReportPage = { items: Report[]; has_more: boolean }

const modules: Record<string, string> = {
  word: 'Word',
  grammar: 'Grammar',
  lesson: 'Reading',
  speaking: 'Speaking',
  shadowing: 'Shadowing',
  writing: 'Writing',
  translation: 'Translation',
}

const categories: Record<string, string> = {
  prompt: 'Prompt or source',
  answer: 'Answer or translation',
  explanation: 'Explanation or reading',
  audio: 'Media',
  other: 'Other',
}

const statusLabels: Record<Status, string> = { pending: 'Pending', resolved: 'Resolved' }

export default function ErrataPage() {
  const [filter, setFilter] = useState<Status | ''>('pending')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ReportPage>({ items: [], has_more: false })
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Report | null>(null)

  useEffect(() => {
    let ignore = false
    async function loadReports() {
      setLoading(true)
      setError('')
      try {
        const params = new URLSearchParams({ status: filter, page: String(page) })
        const result = await adminFetch<ReportPage>('GET', `/errata?${params}`)
        if (!ignore) setData(result)
      } catch (err) {
        if (!ignore) setError(err instanceof Error ? err.message : 'Unable to load reports')
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    void loadReports()
    return () => { ignore = true }
  }, [filter, page, refresh])

  function refreshReports() {
    if (filter && data.items.length === 1 && page > 1) {
      setPage(value => value - 1)
    } else {
      setRefresh(value => value + 1)
    }
  }

  async function reopen(report: Report) {
    if (updating !== null) return
    setUpdating(report.id)
    setError('')
    try {
      await adminFetch('PATCH', `/errata/${report.id}`, { status: 'pending' })
      refreshReports()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report')
    } finally {
      setUpdating(null)
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-header">
        <h2 className="adm-title">Exercise reports</h2>
      </div>
      <p className={styles.intro}>Review the source, make the correction and verify it before resolving the report.</p>
      <div className="adm-toolbar">
        <label htmlFor="errata-status">Status</label>
        <select
          id="errata-status"
          value={filter}
          disabled={updating !== null}
          onChange={(event) => { setFilter(event.target.value as Status | ''); setPage(1) }}
        >
          <option value="pending">Pending</option>
          <option value="resolved">Resolved</option>
          <option value="">All</option>
        </select>
      </div>
      {error && <p className="adm-error" role="alert">{error}</p>}
      {loading ? (
        <p className="adm-loading" role="status">Loading reports…</p>
      ) : (
        <>
          {data.items.length === 0 ? (
            <p className="adm-empty">No matching reports.</p>
          ) : (
            <ul className={styles.list}>
              {data.items.map(report => (
                <li key={report.id} className={styles.report}>
                  <div className={styles.meta}>
                    <strong>{modules[report.module] ?? report.module} · {categories[report.category] ?? report.category}</strong>
                    <span>{statusLabels[report.status]}</span>
                  </div>
                  <h3 className={styles.item}>{report.item_label}</h3>
                  <p className={styles.description}>{report.description}</p>
                  <div className={styles.footer}>
                    <div className={styles.meta}>
                      <span>Report #{report.id}</span>
                      <span>Item {report.item_key}</span>
                      <span>User #{report.user_id}</span>
                      <time dateTime={report.created_at}>{new Date(report.created_at).toLocaleString()}</time>
                    </div>
                    {report.status === 'pending' ? (
                      <button type="button" className="adm-btn" disabled={updating !== null} onClick={() => setEditing(report)}>Edit source</button>
                    ) : (
                      <button type="button" className="adm-btn" disabled={updating !== null} onClick={() => { void reopen(report) }}>
                        {updating === report.id ? 'Updating…' : 'Reopen'}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(page > 1 || data.has_more) && (
            <div className="adm-pagination">
              <button disabled={page === 1 || updating !== null} onClick={() => setPage(value => value - 1)}>Previous</button>
              <span className="adm-pageInfo">Page {page}</span>
              <button disabled={!data.has_more || updating !== null} onClick={() => setPage(value => value + 1)}>Next</button>
            </div>
          )}
        </>
      )}
      {editing && (
        <ErrataContentEditor
          key={editing.id}
          report={editing}
          onClose={() => setEditing(null)}
          onResolved={() => { setEditing(null); refreshReports() }}
        />
      )}
    </div>
  )
}
