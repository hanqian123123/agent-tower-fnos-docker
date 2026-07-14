import type { Socket } from 'socket.io'
import { AuthService } from '../../services/auth.service.js'
import { TunnelService } from '../../services/tunnel.service.js'
import { extractTunnelSessionTokenFromCookieHeader } from '../../utils/tunnel-cookie.js'

type NextFunction = (err?: Error) => void

export interface AuthenticatedSocket extends Socket {
  userId?: string
  username?: string
}

export function authMiddleware(
  socket: AuthenticatedSocket,
  next: NextFunction,
) {
  const headers = socket.request.headers
  const isTunnel = !!(headers['cf-connecting-ip'] || headers['cf-ray'])
  const cookieHeader = socket.request.headers.cookie
  const tunnelToken = extractTunnelSessionTokenFromCookieHeader(cookieHeader)
  const appSession = AuthService.getSessionFromCookieHeader(cookieHeader)

  if (isTunnel && TunnelService.isRunning()) {
    if (!tunnelToken || !TunnelService.validateToken(tunnelToken)) {
      return next(new Error('Unauthorized: valid tunnel session cookie required'))
    }
  }

  if (AuthService.isEnabled()) {
    const configError = AuthService.getConfigError()
    if (configError) {
      return next(new Error(`Authentication is not configured: ${configError}`))
    }
    if (!appSession) {
      return next(new Error('Unauthorized: login required'))
    }
  }

  if (appSession) {
    socket.userId = appSession.userId
    socket.username = appSession.username
  } else if (tunnelToken) {
    socket.userId = tunnelToken
    socket.username = `User-${tunnelToken.slice(0, 6)}`
  } else {
    socket.userId = `anonymous-${socket.id.slice(0, 8)}`
    socket.username = 'Anonymous'
  }

  next()
}
