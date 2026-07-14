import { describe, expect, it } from 'vitest'
import {
  getTunnelAlertDiagnostics,
  isCloudflaredInstallRequiredError,
  isCloudflaredInstallRequiredMessage,
} from '../tunnel-diagnostics'
import type { TunnelStatus } from '@/hooks/use-tunnel'

function tunnelStatus(input: Partial<TunnelStatus>): TunnelStatus {
  return {
    running: true,
    status: 'healthy',
    url: 'https://demo.trycloudflare.com',
    startedAt: '2026-06-02T00:00:00.000Z',
    targetPort: 12580,
    generation: 1,
    lastCheckedAt: '2026-06-02T00:00:10.000Z',
    lastHealthyAt: '2026-06-02T00:00:10.000Z',
    lastRemoteError: null,
    lastLocalError: null,
    lastExitAt: null,
    lastExitCode: null,
    lastExitSignal: null,
    lastError: null,
    lastProcessOutput: null,
    consecutiveRemoteFailures: 0,
    consecutiveLocalFailures: 0,
    canRegenerate: true,
    ...input,
  }
}

describe('getTunnelAlertDiagnostics', () => {
  it('does not treat normal cloudflared startup stderr as an alert', () => {
    const diagnostics = getTunnelAlertDiagnostics(tunnelStatus({
      status: 'healthy',
      lastProcessOutput: [
        '[stderr] 2026-06-02T09:45:00Z INF Thank you for trying Cloudflare Tunnel.',
        'Doing so, without a Cloudflare account, is a quick way to experiment and try it out.',
      ].join('\n'),
    }))

    expect(diagnostics).toBe('')
  })

  it('keeps cloudflared output visible for process exits and startup errors', () => {
    const diagnostics = getTunnelAlertDiagnostics(tunnelStatus({
      status: 'exited',
      running: false,
      url: null,
      lastError: 'cloudflared exited with code 1',
      lastExitCode: 1,
      lastProcessOutput: '[stderr] cloudflared: no such file or directory',
    }))

    expect(diagnostics).toContain('cloudflared exited with code 1')
    expect(diagnostics).toContain('cloudflared: no such file or directory')
  })
})

describe('isCloudflaredInstallRequiredMessage', () => {
  it('detects the optional cloudflared install guidance returned by the server', () => {
    expect(isCloudflaredInstallRequiredMessage(
      'Temporary Cloudflare tunnel is not installed. Rebuild with INSTALL_CLOUDFLARED=1 to enable this optional feature.',
    )).toBe(true)
  })

  it('detects legacy missing binary diagnostics', () => {
    expect(isCloudflaredInstallRequiredMessage(
      'spawn /opt/agent-tower/node_modules/cloudflared/bin/cloudflared ENOENT',
    )).toBe(true)
  })

  it('does not treat generic cloudflared startup text as an install problem', () => {
    expect(isCloudflaredInstallRequiredMessage(
      'cloudflared version 2026.6.1 registered tunnel connection',
    )).toBe(false)
  })
})

describe('isCloudflaredInstallRequiredError', () => {
  it('detects ApiError details from the tunnel route', () => {
    const error = Object.assign(new Error('Request failed'), {
      details: {
        error: 'Temporary Cloudflare tunnel is not installed. Rebuild with INSTALL_CLOUDFLARED=1.',
      },
    })

    expect(isCloudflaredInstallRequiredError(error)).toBe(true)
  })
})
