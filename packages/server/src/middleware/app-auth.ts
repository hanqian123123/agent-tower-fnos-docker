import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from '../services/auth.service.js';

function isStaticAsset(url: string): boolean {
  return url.startsWith('/assets/')
    || url === '/favicon.ico'
    || url === '/vite.svg'
    || url === '/manifest.webmanifest';
}

function getPathname(url: string): string {
  return new URL(url, 'http://localhost').pathname;
}

function isPublicApi(pathname: string): boolean {
  return pathname === '/api/health'
    || pathname === '/api/auth/me'
    || pathname === '/api/auth/login'
    || pathname === '/api/auth/logout'
    || pathname === '/api/auth/credentials'
    || pathname === '/api/tunnel/bootstrap'
    || pathname === '/api/tunnel/health';
}

function isLoginPage(pathname: string): boolean {
  return pathname === '/login';
}

function isDocumentRequest(request: FastifyRequest): boolean {
  const accept = request.headers.accept;
  return request.method === 'GET'
    && (
      request.headers['sec-fetch-dest'] === 'document'
      || (typeof accept === 'string' && accept.includes('text/html'))
    );
}

function buildLoginRedirect(request: FastifyRequest): string {
  const redirectTo = new URL(request.url, 'http://localhost');
  const login = new URL('/login', 'http://localhost');
  const target = `${redirectTo.pathname}${redirectTo.search}`;
  if (target !== '/login') {
    login.searchParams.set('redirect', target);
  }
  return `${login.pathname}${login.search}`;
}

export async function appAuthHook(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!AuthService.isEnabled()) return;

  const url = request.url;
  const pathname = getPathname(url);
  if (isStaticAsset(pathname) || isPublicApi(pathname) || isLoginPage(pathname)) return;

  const configError = AuthService.getConfigError();
  if (configError) {
    reply.code(503).send({
      error: 'Authentication is not configured',
      message: configError,
    });
    return;
  }

  const session = AuthService.getSessionFromRequest(request);
  if (session) return;

  if (url.startsWith('/api') || url.startsWith('/socket.io')) {
    reply.code(401).send({
      error: 'Unauthorized',
      message: 'Login required',
    });
    return;
  }

  if (isDocumentRequest(request)) {
    reply.redirect(buildLoginRedirect(request), 302);
    return;
  }

  reply.code(401).send({
    error: 'Unauthorized',
    message: 'Login required',
  });
}
