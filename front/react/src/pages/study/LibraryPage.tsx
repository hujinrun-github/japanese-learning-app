import { useInterfaceText } from '@/i18n/interfaceText'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import { useLookup } from '../search/useLookup'
import type { LessonSummary } from '@/types/api'
import type { Props } from './Studio'

export function Library({ go }: Props) {
  const ui = useInterfaceText()

  const { t } = useTranslation(),
    { user } = useAuth()
  const level = user?.jlpt_levels?.[0] || 'N5'
  const entries = [
    ['words', '/words/review?queue=new&level=' + level, t('coast.soloWords'), '語'],
    ['lesson', '/lesson?level=' + level, t('coast.soloRead'), '読'],
    ['listening', '/listening', t('coast.soloListen'), '聴'],
    ['grammar', '/grammar?level=' + level, t('coast.soloGrammar'), '文'],
    ['speaking', '/speaking', t('coast.soloSpeak'), '話'],
    ['translation', '/translation', t('coast.soloTranslate'), '訳'],
    ['writing', '/writing', t('coast.soloWrite'), '書'],
  ]
  return (
    <>
      <h1>{t('coast.solo')}</h1>
      <div className="coast-tiles">
        {entries.map(([key, path, description, mark]) => (
          <Link to={path} key={key}>
            <span lang="ja">{mark}</span>
            <div>
              <h3>{t('nav.' + key)}</h3>
              <small>{description}</small>
            </div>
          </Link>
        ))}
      </div>
      <section>
        <h2>{t('coast.materials')}</h2>
        <div className="row">
          <Link to="/search?type=words">{t('coast.library')}</Link>
          <Link to="/words/review?level=all">{t('coast.dueWords')}</Link>
          <Link to="/shadowing">{t('coast.voice')}</Link>
          <Link to="/writing/questions">{t('coast.question')}</Link>
          <Link to="/favorites">{t('nav.favorites')}</Link>
          <Link to="/notes">{t('nav.notes')}</Link>
        </div>
      </section>
      <section>
        <h2>{t('coast.examples')}</h2>
        <div className="row">
          <button onClick={() => go('course')}>{ui('海边之约')}</button>
          <button onClick={() => go('studio')}>{ui('读听自习室')}</button>
          <button onClick={() => go('words')}>{ui('车站单词')}</button>
          <button onClick={() => go('examples')}>{ui('分步练习')}</button>
        </div>
      </section>
    </>
  )
}
export function ShadowLibrary() {
  const ui = useInterfaceText()

  const { t } = useTranslation()
  const { result, retry } = useLookup<(LessonSummary & { shadowing_enabled?: boolean })[]>('/api/v1/lessons')
  const list = result.status === 'ready' ? result.data?.filter((i) => i.shadowing_enabled) : []
  return (
    <div className="study">
      <h1>{t('coast.voice')}</h1>
      {result.status === 'loading' ? (
        <p role="status">{ui('正在查找可跟读的课文…')}</p>
      ) : result.status === 'error' ? (
        <button onClick={retry}>{ui('加载失败，重试')}</button>
      ) : list?.length ? (
        list.map((x) => (
          <Link key={x.id} className="line" to={'/lesson/' + x.id + '/shadowing?back=%2Fshadowing'}>
            {x.title}
          </Link>
        ))
      ) : (
        <p>
          {ui('暂未发现可跟读的课文。')}
          <Link to="/lesson">{ui('浏览课文')}</Link> <Link to="/speaking">{ui('选择口语材料')}</Link>
        </p>
      )}
    </div>
  )
}
