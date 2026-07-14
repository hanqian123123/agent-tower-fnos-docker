import type { TunnelStatus } from '@/hooks/use-tunnel'

function present(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function getTunnelAlertDiagnostics(status: TunnelStatus | undefined): string {
  if (!status) return ''

  const diagnostics = [
    present(status.lastLocalError),
    present(status.lastRemoteError),
    present(status.lastError),
  ].filter((value): value is string => value !== null)

  const processOutput = present(status.lastProcessOutput)
  const shouldShowProcessOutput = Boolean(processOutput)
    && (status.status === 'error' || status.status === 'exited' || Boolean(present(status.lastError)))

  if (processOutput && shouldShowProcessOutput) {
    diagnostics.push(processOutput)
  }

  return diagnostics.join('\n')
}

export function isCloudflaredInstallRequiredMessage(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const normalized = value.toLowerCase()
  return normalized.includes('temporary cloudflare tunnel is not installed')
    || normalized.includes('install_cloudflared=1')
    || normalized.includes('cloudflared') && normalized.includes('enoent')
}

export function isCloudflaredInstallRequiredError(error: unknown): boolean {
  if (isCloudflaredInstallRequiredMessage(error)) return true

  if (error instanceof Error && isCloudflaredInstallRequiredMessage(error.message)) {
    return true
  }

  if (typeof error === 'object' && error !== null) {
    const details = (error as { details?: unknown }).details
    if (typeof details === 'object' && details !== null) {
      return Object.values(details).some(isCloudflaredInstallRequiredMessage)
    }
  }

  return false
}

export const CLOUDFLARED_INSTALL_COMMAND = `APP_DIR="/vol2/1000/docker/agent-tower"
cd "$APP_DIR"

cp deploy/fnos/.env deploy/fnos/.env.bak.cloudflared.$(date +%Y%m%d%H%M%S)

if grep -q '^INSTALL_CLOUDFLARED=' deploy/fnos/.env; then
  sed -i 's|^INSTALL_CLOUDFLARED=.*|INSTALL_CLOUDFLARED=1|' deploy/fnos/.env
else
  printf '\\nINSTALL_CLOUDFLARED=1\\n' >> deploy/fnos/.env
fi

sudo docker compose --env-file deploy/fnos/.env -f deploy/fnos/compose.yaml build agent-tower
sudo docker compose --env-file deploy/fnos/.env -f deploy/fnos/compose.yaml up -d --force-recreate`
