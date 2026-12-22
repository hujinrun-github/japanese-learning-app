import { Suspense } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { authPath } from './returnTo'
import { useAuth } from '@/contexts/AuthContext'
import { PageShell } from '@/components/layout/PageShell'
import { Spinner } from '@/components/ui/Spinner'

export function ProtectedLayout() {
  const { isAuthenticated, token } = useAuth()
  const { pathname, search, hash } = useLocation()

  // Token is still being restored from localStorage (initial render)
  if (token === null && localStorage.getItem('token')) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: '4rem' }}>
        <Spinner size="lg" />
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to={authPath('/login', pathname + search + hash)} replace />
  }

  return (
    <PageShell key={token}>
      <Suspense fallback={<Spinner size="lg" />}>
        <Outlet />
      </Suspense>
    </PageShell>
  )
}
