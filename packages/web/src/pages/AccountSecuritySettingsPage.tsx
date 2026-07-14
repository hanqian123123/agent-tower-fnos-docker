import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api-client'
import { getAuthStatus, logout, updateCredentials } from '@/lib/auth'
import {
  SettingsPageContainer,
  SettingsPageHeader,
  SettingsRow,
} from '@/components/settings/SettingsSection'

export function AccountSecuritySettingsPage() {
  const [authEnabled, setAuthEnabled] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [accountUsername, setAccountUsername] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingCredentials, setSavingCredentials] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    let cancelled = false

    getAuthStatus()
      .then((status) => {
        if (cancelled) return
        setAuthEnabled(status.enabled)
        setConfigured(status.configured)
        setAccountUsername(status.username)
      })
      .catch(() => {
        if (!cancelled) {
          setAuthEnabled(false)
          setConfigured(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const handleCredentialsSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const username = accountUsername.trim()
    if (!username) {
      toast.error('Username is required')
      return
    }
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match')
      return
    }

    setSavingCredentials(true)
    try {
      const status = await updateCredentials({
        currentPassword,
        username,
        newPassword,
      })
      setAuthEnabled(status.enabled)
      setConfigured(status.configured)
      setAccountUsername(status.username)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.success('Login credentials updated')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update login credentials')
    } finally {
      setSavingCredentials(false)
    }
  }, [accountUsername, confirmPassword, currentPassword, newPassword])

  const handleLogout = useCallback(async () => {
    setLoggingOut(true)
    try {
      await logout()
      window.location.href = '/login'
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to sign out')
      setLoggingOut(false)
    }
  }, [])

  const statusText = authEnabled
    ? 'Login protection is enabled. Changes take effect immediately.'
    : 'Login protection is currently disabled. You can save credentials now, then enable AGENT_TOWER_AUTH_ENABLED=1 in deployment env.'

  return (
    <SettingsPageContainer>
      <SettingsPageHeader
        title="Account security"
        description="Manage the username and password used by the public login page."
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? 'Signing out...' : 'Sign out'}
          </Button>
        }
        className="mb-1"
      />

      <div className="divide-y divide-border/60">
        <SettingsRow
          label="Login status"
          description={statusText}
          align="center"
        >
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
            {authEnabled ? 'Enabled' : 'Disabled'}
          </div>
        </SettingsRow>

        <SettingsRow
          label="Login account"
          description={configured ? 'Changes update the current session.' : 'First-time setup does not require the current password.'}
          controlWidth="fixed"
        >
          <form onSubmit={handleCredentialsSubmit} className="space-y-3">
            <Input
              autoComplete="username"
              value={accountUsername}
              onChange={(event) => setAccountUsername(event.target.value)}
              placeholder="Username"
              disabled={savingCredentials}
            />
            <Input
              autoComplete="current-password"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder={configured ? 'Current password' : 'Current password (not required first time)'}
              disabled={savingCredentials}
            />
            <Input
              autoComplete="new-password"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="New password"
              disabled={savingCredentials}
            />
            <Input
              autoComplete="new-password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Confirm new password"
              disabled={savingCredentials}
            />
            <Button
              type="submit"
              size="sm"
              className="w-full"
              disabled={savingCredentials || !accountUsername || !newPassword || !confirmPassword}
            >
              {savingCredentials ? 'Saving...' : 'Update credentials'}
            </Button>
          </form>
        </SettingsRow>
      </div>
    </SettingsPageContainer>
  )
}
