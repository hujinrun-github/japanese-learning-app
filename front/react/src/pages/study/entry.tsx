import {useInterfaceText} from '@/i18n/interfaceText'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { apiFetch } from '@/api/client'
import { primary, type Study, forms } from './model'

export const enabled = import.meta.env.VITE_STUDY_V2 !== 'off'
export const homeEnabled = enabled && import.meta.env.VITE_STUDY_HOME !== 'off'
export function Entry({ plan = false }: { plan?: boolean }) {
  const ui = useInterfaceText()

  const { t } = useTranslation()
  return enabled ? (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, paddingBlock: 12 }}>
      <Link to={plan ? '/study?view=today' : '/study'}>{plan ? ui('今日练习与偏好') : t('nav.studio')}</Link>
      <Link to="/study?view=review">{ui('回顾与续练')}</Link>
    </div>
  ) : null
}

export function useRecommendation(active: boolean) {
  const [s, set] = useState<Study>()
  useEffect(() => {
    if (!active) return
    const abort = new AbortController()
    apiFetch<Study>('GET', '/api/v1/study?summary', undefined, abort.signal)
      .then(set)
      .catch((err) => {
        if (!abort.signal.aborted) console.warn('study summary unavailable', err)
      })
    return () => abort.abort()
  }, [active])
  return s
}
export function pickStudy(s: Study | undefined, started: boolean, legacy: boolean) {
  if (!s || s.Prefs.Rest) return
  const current =
    s.Current || (s.Unsubmitted && s.Page) || Object.keys(s.Drafts).find((id) => !!s.Drafts[id].Answer)
  const id = current || s.Plan.List?.[0]
  if (!id || !s.Items[id]) return
  const type = primary(!!current, started, legacy, id !== 'intro')
  if (type === 'legacy') return
  const item = s.Items[id]
  return {
    id,
    link: '/study?view=item&id=' + id,
    title: item.Title,
    minutes: item.Cost,
    reason: current
      ? '继续未完成的练习'
      : s.Plan.Return
        ? '从熟悉的内容开始'
        : id === 'intro'
          ? '三分钟学会一个新表达'
          : '复核到期的能力',
  }
}
export function WordAbility({ word, s }: { word: string; s?: Study }) {
  const ui = useInterfaceText()

  if (!s) return null
  const entry = Object.values(s.Due)
    .filter(
      (d) =>
        s.Items[d.ID]?.Word === word && d.Day <= s.Day && s.Items[d.ID].F >= 1 && s.Items[d.ID].F <= 6,
    )
    .sort((a, b) => Number(!!b.Weak) - Number(!!a.Weak) || a.Day.localeCompare(b.Day))[0]
  if (!entry) return null
  const q = s.Items[entry.ID],
    next = s.Plan.Next[q.Target]
  return (
    <Link to={'/study?view=' + (next ? 'item' : 'retry') + '&id=' + (next || q.ID)}>
      {ui('先练')}{forms[q.F]} {ui('· 返回后评级')}
    </Link>
  )
}
