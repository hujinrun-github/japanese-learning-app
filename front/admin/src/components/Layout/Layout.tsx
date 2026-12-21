import { useEffect, useState } from 'react'
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom'
import styles from './Layout.module.css'

const NAV_ITEMS = [
  { to: '/words', label: 'Words', icon: 'M4 4h15v16H4zM8 4v16' },
  { to: '/grammar', label: 'Grammar', icon: 'M4 4h16v16H4zM7 10h10M7 14h7' },
  { to: '/speaking', label: 'Speaking', icon: 'M9 4h6v10H9zM5 12q7 12 14 0M12 18v4' },
  { to: '/writing', label: 'Writing', icon: 'M4 20l2-6L17 3l4 4L10 18z' },
  { to: '/translation', label: 'Translation', icon: 'M3 8h17l-5-5M21 16H4l5 5' },
  { to: '/practice-links', label: 'Practice links', icon: 'M8 7l2-3h8v7l-4 3M15 17l-3 3H4v-7l4-3M9 15l6-6' },
  { to: '/shadowing-materials', label: 'Shadowing', icon: 'M3 5h17v14H3zM10 9l5 3-5 3z' },
  { to: '/users', label: 'Users', icon: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 8 0 0 1 16 0' },
  { to: '/records', label: 'Records', icon: 'M5 20V9m7 11V4m7 16v-7' },
  { to: '/errata', label: 'Errata', icon: 'M5 4h14v16H5zM12 7v6m0 2v2' },
] as const

export default function Layout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [night,setNight]=useState(document.documentElement.dataset.theme==='night')
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  function handleLogout() {
    sessionStorage.removeItem('admin_token')
    navigate('/login')
  }

  return (
    <div className={`${styles.layout} ${collapsed ? styles.collapsed : ''} ${mobileOpen ? styles.mobileOpen : ''}`}>
      <div
        className={styles.backdrop}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />
      <aside className={styles.sidebar} aria-label="Admin navigation">
        <div className={styles.brand}>
          <span className={styles.brandIcon}>あ</span>
          <span className={styles.brandName}>Admin Panel</span>
          <span className={styles.brandSub}>Japanese Learning</span>
          <button
            className={styles.sidebarCloseBtn}
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            ✕
          </button>
        </div>
        <nav className={styles.nav}>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              aria-label={item.label} title={collapsed ? item.label : undefined}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                isActive ? `${styles.navItem} ${styles.active}` : styles.navItem
              }
            >
              <span className={styles.navIcon}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d={item.icon}/></svg></span>
              <span className={styles.navLabel}>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className={styles.navFooter}>
          <span className={styles.footerText}>v0.1 · admin</span>
        </div>
      </aside>
      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.topLeft}>
            <button
              className={`${styles.collapseBtn} ${styles.desktopCollapseBtn}`}
              onClick={() => setCollapsed(!collapsed)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? '›' : '‹'}
            </button>
            <button
              className={`${styles.collapseBtn} ${styles.mobileMenuBtn}`}
              onClick={() => setMobileOpen(true)}
              title="Open navigation"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
            >
              <svg width="20" height="20" aria-hidden="true" viewBox="0 0 20 20"><path stroke="currentColor" d="M2 4h16M2 10h16M2 16h16"/></svg>
            </button>
            <h1 className={styles.topTitle}>Admin Panel</h1>
            <span className={styles.topBreadcrumb}>/ Japanese Learning</span>
          </div>
          <button className={styles.collapseBtn} aria-label="Switch appearance" onClick={()=>{const mode=night?'coast':'night';localStorage.setItem('coast.theme',mode);document.documentElement.dataset.theme=mode;setNight(!night)}}>{night?'Coast':'Night'}</button>
          <button className={styles.logoutBtn} onClick={handleLogout}>
            Logout
          </button>
        </header>
        <main className={styles.content}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
