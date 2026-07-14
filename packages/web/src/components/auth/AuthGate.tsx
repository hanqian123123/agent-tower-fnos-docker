import { useEffect, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { ApiError } from '@/lib/api-client'
import { getAuthStatus, type AuthStatus } from '@/lib/auth'
import { socketManager } from '@/lib/socket/manager'
import { LoginPage } from '@/pages/LoginPage'
import { FullscreenLoading } from '@/components/loading/FullscreenLoading'

type AuthGateProps = {
  children: ReactNode
}

export function AuthGate({ children }: AuthGateProps) {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    getAuthStatus()
      .then((nextStatus) => {
        if (cancelled) return
        setStatus(nextStatus)
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          setStatus({
            enabled: true,
            configured: true,
            username: 'admin',
            authenticated: false,
            user: null,
          })
          setError(null)
          return
        }
        setError(err instanceof Error ? err.message : 'Failed to load authentication status')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const authenticated = status && (!status.enabled || status.authenticated)
    if (!authenticated) {
      socketManager.disconnect()
      return
    }

    socketManager.connect()
    return () => socketManager.disconnect()
  }, [status])

  if (loading) {
    return <FullscreenLoading />
  }

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3 text-sm shadow-sm">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
          <span>{error}</span>
        </div>
      </main>
    )
  }

  if (status?.enabled && !status.authenticated) {
    return <LoginPage authStatus={status} onAuthenticated={setStatus} />
  }

  return <>{children}</>
}
