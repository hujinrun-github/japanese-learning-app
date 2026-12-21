import { FloatingSearchButton } from '../search/ContextualSearch'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher'
import { safeReturnTo } from '@/router/returnTo'
import { focus, section } from './library'
import { useLibrary } from './Practice'
import './coast.css'

const tabs = ['today', 'solo', 'review', 'stats'] as const
const paths = [
  'M4 6h16v15H4z M4 11h16 M8 3v5M16 3v5M8 15h3',
  'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  'M4 11a8 8 0 1 1 2 7M4 5v6h6M12 8v5l3 2',
  'M4 20V9m7 11V4m7 16v-7',
  'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  'M3 21a9 7 0 0 1 18 0M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  'M20 12H4m7-7-7 7 7 7',
]
function Icon({ n }: { n: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[n]} />
    </svg>
  )
}
export function Appearance() {
  const { t } = useTranslation()
  const store = useLibrary()
  const [night, setNight] = useState(document.documentElement.dataset.theme === 'night')
  return (
    <div className="coast-actions">
      <b>{t('coast.look')}</b>
      {[false, true].map((n) => (
        <button
          key={String(n)}
          aria-pressed={night === n}
          onClick={() => {
            const theme = n ? 'night' : 'coast'
            document.documentElement.dataset.theme = theme
            localStorage.setItem('coast.theme', theme)
            setNight(n)
            if (store?.state)
              void store.send({ Op: 'prefs', Prefs: { ...store.state.Prefs, Theme: n ? 2 : 0 } })
          }}
        >
          {t(n ? 'coast.night' : 'coast.day')}
        </button>
      ))}
    </div>
  )
}

function Frame({ children }: { children: ReactNode }) {
  const loc = useLocation(),
    navigate = useNavigate()
  const { pathname, search, state } = loc,
    p = new URLSearchParams(search)
  const { t, i18n } = useTranslation(),
    { logout } = useAuth()
  const [menu, setMenu] = useState(false)
  const active = section(pathname, search),
    exercise = focus(pathname, search)
  const session = useLibrary()
  const lookup = (
    <FloatingSearchButton className="lookup" onOpen={() => setMenu(false)}>
      <Icon n={4} />
      <span>{t('nav.search')}</span>
    </FloatingSearchButton>
  )
  const tabLinks = tabs.map((id, i) => (
    <Link key={id} aria-current={active === id ? 'page' : undefined} to={i ? '/study?view=' + id : '/'}>
      <Icon n={i} />
      {t('coast.' + id)}
    </Link>
  ))
  const source =
    p.get('back') ||
    state?.fromSearch ||
    state?.back ||
    (state?.lessonListSearch
      ? '/lesson?' + state.lessonListSearch
      : state?.grammarListSearch
        ? '/grammar?' + state.grammarListSearch
        : '')
  const fallback =
    pathname === '/grammar'
      ? '/grammar'
      : pathname.startsWith('/lesson/')
        ? pathname.endsWith('/shadowing')
          ? pathname.replace('/shadowing', '')
          : '/lesson'
        : pathname.startsWith('/grammar/')
          ? '/grammar'
          : pathname.startsWith('/listening/')
            ? '/listening'
            : pathname.startsWith('/writing/')
              ? '/writing'
              : pathname.startsWith('/translation/')
                ? p.get('from') === 'favorites'
                  ? '/favorites'
                  : '/translation'
                : pathname === '/speaking'
                  ? '/speaking'
                  : '/study?view=solo'
  const dest = safeReturnTo(source || fallback)
  const progress = session?.state
  useEffect(() => {
    setMenu(false)
    window.scrollTo(0, 0)
  }, [loc.key])
  useEffect(() => {
    document.title =
      (document.querySelector('main h1')?.textContent || t('coast.' + (active || 'tools'))) +
      ' · ' +
      t('common.appName')
  }, [loc.key, t, active])
  useEffect(() => {
    if (!menu) return
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenu(false)
        document.getElementById('account-menu')?.focus()
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [menu])
  useEffect(() => {
    if (progress) {
      const theme = progress.Prefs.Theme === 2 ? 'night' : 'coast'
      localStorage.setItem('coast.theme', theme)
      document.documentElement.dataset.theme = theme
    }
  }, [progress?.Prefs.Theme])
  return (
    <div className={exercise ? 'coast focus' : 'coast'}>
      {exercise ? (
        <header className="coast-focus">
          <Link to={dest}>
            <Icon n={6} />
            {t('coast.pause')}
          </Link>
          <strong>
            {t(
              'nav.' +
                ({
                  study: p.get('view')==='words'?'words':p.get('view')==='deep'?'listening':p.get('view')==='read'?'lesson':'studio',
                  words: 'words',
                  lesson: 'lesson',
                  listening: 'listening',
                  grammar: 'grammar',
                  speaking: 'speaking',
                  writing: 'writing',
                  translation: 'translation',
                }[pathname.split('/')[1]] || 'studio'),
            )}
          </strong>
          {progress?.Current && pathname === '/study' ? (
            <span>
              {(progress.Done?.length || 0) + 1} /{' '}
              {(progress.Done?.length || 0) + 1 + (progress.Queue?.length || 0)}
            </span>
          ) : null}
          {progress && (
            <button
              className="focus-look"
              aria-label={t('coast.look')}
              onClick={() =>
                void session?.send({
                  Op: 'prefs',
                  Prefs: { ...progress.Prefs, Theme: progress.Prefs.Theme === 2 ? 0 : 2 },
                })
              }
            >
              {t(progress.Prefs.Theme === 2 ? 'coast.day' : 'coast.night')}
            </button>
          )}
          <select
            className="practice-language"
            aria-label="Language"
            value={i18n.language}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
          >
            <option value="zh">中</option>
            <option value="ja">日</option>
            <option value="en">EN</option>
          </select>
          {lookup}
        </header>
      ) : (
        <header className="coast-head">
          <div>
            <Link className="coast-brand" to="/">
              <span className="brand-mark">あ</span>
              {t('common.appName')}
            </Link>
            <nav aria-label={t('coast.nav')}>{tabLinks}</nav>
            <div className="coast-tools">
              {lookup}
              <button
                id="account-menu"
                aria-expanded={menu}
                aria-label={t('coast.tools')}
                onClick={() => setMenu(!menu)}
              >
                <Icon n={5} />
                <span>{t('coast.tools')}</span>
              </button>
            </div>
            {menu && (
              <>
                <button
                  className="coast-scrim"
                  aria-label={t('common.close')}
                  onClick={() => setMenu(false)}
                />
                <div className="coast-menu">
                  <Link to="/">{t('coast.today')}</Link>
                  <Link to="/search">{t('nav.search')}</Link>
                  {['settings', 'favorites', 'notes', 'mistakes', 'errata'].map((k) => (
                    <Link key={k} to={'/' + k}>
                      {t(k === 'errata' ? 'errata.history.title' : 'nav.' + k)}
                    </Link>
                  ))}
                  <LanguageSwitcher />
                  <button
                    onClick={() => {
                      logout()
                      navigate('/login', { replace: true })
                    }}
                  >
                    {t('nav.logout')}
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
      )}
      <main>{children}</main>
      {!exercise && (
        <nav className="coast-dock" aria-label={t('coast.nav')}>
          {tabLinks}
        </nav>
      )}
    </div>
  )
}
export function CoastShell({ children }: { children: ReactNode }) {
  return <Frame>{children}</Frame>
}
