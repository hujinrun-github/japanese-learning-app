import {useInterfaceText} from '@/i18n/interfaceText'
import {grammarIntent} from '../grammar/intent'
import {withBack} from '../study/library'
import { enabled } from '../study/entry'
import { Link,useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import type { JLPTLevel } from '@/types/api'
import { Spinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { FavoriteButton } from './FavoriteButton'
import { useFavorites } from './FavoritesProvider'
import { favoriteKey, favoriteKinds, type FavoriteKind } from './favorites'
import styles from './FavoritesPage.module.css'

const sentenceModules: Partial<Record<FavoriteKind, FavoriteKind>> = {
  lesson_sentence: 'lesson',
  reading_sentence: 'lesson',
  listening_sentence: 'listening',
}
const filters = ['all', ...favoriteKinds.filter(kind => !sentenceModules[kind])] as const

export function FavoritesPage() {
  const { t } = useTranslation()
  const ui=useInterfaceText()
  const favorites = useFavorites()
  const [params,setParams]=useSearchParams()
  const kind=filters.find(f=>f===params.get('kind'))||'all'
  const search=params.get('q')||''
  const back='/favorites'+(params.size?'?'+params:'')
  function update(key:string,value:string){
    const next=new URLSearchParams(params)
    if(value)next.set(key,value)
    else next.delete(key)
    setParams(next,{replace:true})
  }
  const query = search.trim().toLocaleLowerCase()
  const results = (favorites?.items ?? []).filter(item => {
    const inModule = kind === 'all' || kind === (sentenceModules[item.kind] ?? item.kind)
    return inModule && (!query || `${item.title} ${item.detail}`.toLocaleLowerCase().includes(query))
  }).sort((a, b) => a.title.localeCompare(b.title))
  const ready = favorites?.status === 'ready'

  return <div className={styles.page}>
    <header className={styles.header}>
      <h1>{t('nav.favorites')}</h1>
      <input type="search" value={search} aria-label={t('favorites.search')}
        placeholder={t('favorites.search')} onChange={event => update('q',event.target.value)} />
    </header>
    <div className={styles.filters} role="group" aria-label={t('favorites.filter')}>
      {filters.map(filter => <button key={filter} type="button" aria-pressed={filter === kind}
        onClick={() => update('kind',filter)}>{t(`favorites.kinds.${filter}`)}</button>)}
    </div>
    {!favorites || favorites.status === 'loading' ? <div className={styles.center}><Spinner /></div> : null}
    {favorites?.status === 'error' && <div className={styles.center} role="alert">
      <p>{t('favorites.loadError')}</p>
      <button type="button" className={styles.favoriteButton} onClick={favorites.retry}>{t('favorites.retry')}</button>
    </div>}
    {ready && results.length === 0 && <EmptyState
      title={t(favorites.items.length ? 'favorites.noMatches' : 'favorites.empty')}
      description={t(favorites.items.length ? 'favorites.tryFilters' : 'favorites.emptyHint')} />}
    {ready && results.length > 0 && <>
      <p className={styles.count} role="status">{t('favorites.count', { count: results.length })}</p>
      <ul className={styles.results}>
        {results.map(item => {
          const title=item.kind==='grammar'?ui(grammarIntent({name:item.title,meaning:'',id:Number(item.key)})):item.title
          return <li className={styles.card} key={favoriteKey(item)}>
          <div className={styles.meta}><span>{t(`favorites.kinds.${item.kind}`)}</span>
            {item.jlpt_level && <Badge level={item.jlpt_level as JLPTLevel} size="sm" />}</div>
          <h2>{item.path ? title : t('favorites.unavailable')}</h2>
          {item.detail && item.kind!=='grammar'&& <p className={styles.detail}>{item.detail}</p>}
          <div className={styles.actions}>
            {item.path && (enabled || !item.path.startsWith('/study?')) && <Link to={withBack(item.path,back)} aria-label={`${t('favorites.open')} · ${title}`}>{t('favorites.open')} →</Link>}
            <FavoriteButton target={item} showRemove />
          </div>
        </li>})}
      </ul>
    </>}
  </div>
}
