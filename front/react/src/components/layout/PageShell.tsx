import { CoastShell } from '@/pages/study/CoastShell'
import {enabled} from '@/pages/study/entry'
import { PracticeProvider } from '@/pages/study/Practice'
import { useEffect, Fragment, type ReactNode } from 'react'
import { TopNavBar } from './TopNavBar'
import { BottomTabBar } from './BottomTabBar'
import { ContextualSearchProvider } from '@/pages/search/ContextualSearch'
import ContextualSearchDialog from '@/pages/search/ContextualSearchDialog'
import { FavoritesProvider } from '@/pages/favorites/FavoritesProvider'
import styles from './PageShell.module.css'

interface PageShellProps {
  children: ReactNode
  title?: string
}

export function PageShell({ children, title }: PageShellProps) {
  useEffect(() => {
    document.title = title ? `${title} — 日本語学習` : '日本語学習'
  }, [title])

  const Provider = enabled ? PracticeProvider : Fragment
  return (
    <FavoritesProvider>
      <Provider>
      <ContextualSearchProvider dialog={ContextualSearchDialog}>
        {enabled?<CoastShell>{children}</CoastShell>:<div className={styles.shell}>
          <TopNavBar />
          <main className={styles.main}>{children}</main>
          <BottomTabBar />
        </div>}
      </ContextualSearchProvider>
      </Provider>
    </FavoritesProvider>
  )
}
