import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { resolveDataDir } from '../utils/data-dir.js';

const scrypt = promisify(scryptCallback);

const SESSION_COOKIE_NAME = 'agent_tower_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SCRYPT_KEY_LENGTH = 64;

type SessionPayload = {
  sub: string;
  username: string;
  iat: number;
  exp: number;
};

export type AuthSession = {
  userId: string;
  username: string;
};

export type PasswordHashResult = {
  hash: string;
  salt: string;
  encoded: string;
};

export type AuthCredentialsUpdateInput = {
  currentPassword?: string;
  username: string;
  newPassword: string;
};

type AuthFileConfig = {
  username?: string;
  passwordHash?: string;
  sessionSecret?: string;
  updatedAt?: string;
};

function isTruthy(value?: string): boolean {
  return /^(1|true|yes|on)$/i.test(value ?? '');
}

function base64UrlEncode(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function base64UrlDecode(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

function safeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function getAuthConfigPath(): string {
  return path.join(resolveDataDir(), 'auth.json');
}

function readAuthFileConfig(): AuthFileConfig {
  const filePath = getAuthConfigPath();
  if (!existsSync(filePath)) return {};

  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as AuthFileConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAuthFileConfig(config: AuthFileConfig): void {
  const filePath = getAuthConfigPath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmpPath, filePath);
}

function getPasswordHashConfig(): string | null {
  return readAuthFileConfig().passwordHash?.trim()
    || process.env.AGENT_TOWER_AUTH_PASSWORD_HASH?.trim()
    || null;
}

function getSessionSecret(): string | null {
  return readAuthFileConfig().sessionSecret?.trim()
    || process.env.AGENT_TOWER_SESSION_SECRET?.trim()
    || null;
}

function getUsername(): string {
  return readAuthFileConfig().username?.trim()
    || process.env.AGENT_TOWER_AUTH_USERNAME?.trim()
    || 'admin';
}

function isHttpsRequest(request: FastifyRequest): boolean {
  const forwardedProto = request.headers['x-forwarded-proto'];
  const forwarded = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  return request.protocol === 'https'
    || (typeof forwarded === 'string' && forwarded.split(',')[0]?.trim() === 'https');
}

function hmac(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function parsePasswordHashConfig(value: string): { scheme: string; salt: string; hash: string } | null {
  const separator = value.includes(':') ? ':' : '$';
  const [scheme, salt, hash] = value.split(separator);
  if (!scheme || !salt || !hash) return null;
  return { scheme, salt, hash };
}

export class AuthService {
  static readonly sessionCookieName = SESSION_COOKIE_NAME;

  static isEnabled(): boolean {
    return isTruthy(process.env.AGENT_TOWER_AUTH_ENABLED);
  }

  static isConfigured(): boolean {
    return !!getPasswordHashConfig() && !!getSessionSecret();
  }

  static getConfigError(): string | null {
    if (!this.isEnabled()) return null;
    if (!getPasswordHashConfig()) return 'AGENT_TOWER_AUTH_PASSWORD_HASH is required when auth is enabled';
    if (!getSessionSecret()) return 'AGENT_TOWER_SESSION_SECRET is required when auth is enabled';
    return null;
  }

  static getPublicStatus() {
    return {
      enabled: this.isEnabled(),
      configured: this.isConfigured(),
      username: getUsername(),
    };
  }

  static async hashPassword(password: string, salt = randomBytes(16).toString('base64url')): Promise<PasswordHashResult> {
    if (!password) {
      throw new Error('Password cannot be empty');
    }

    const key = await scrypt(password, salt, SCRYPT_KEY_LENGTH) as Buffer;
    const hash = key.toString('base64url');
    return {
      hash,
      salt,
      encoded: `scrypt:${salt}:${hash}`,
    };
  }

  static async verifyPassword(username: string, password: string): Promise<boolean> {
    const expectedUsername = getUsername();
    const passwordHash = getPasswordHashConfig();
    if (!passwordHash || !safeEqualString(username, expectedUsername)) return false;

    const parsed = parsePasswordHashConfig(passwordHash);
    if (!parsed || parsed.scheme !== 'scrypt') return false;

    const result = await this.hashPassword(password, parsed.salt);
    return safeEqualString(result.hash, parsed.hash);
  }

  static async updateCredentials(input: AuthCredentialsUpdateInput): Promise<AuthSession> {
    const username = input.username.trim();
    if (!username) {
      throw new Error('Username cannot be empty');
    }
    if (input.newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters');
    }

    const existingHash = getPasswordHashConfig();
    if (existingHash) {
      const currentUsername = getUsername();
      const currentPassword = input.currentPassword ?? '';
      const ok = await this.verifyPassword(currentUsername, currentPassword);
      if (!ok) {
        const err = new Error('Current password is incorrect');
        err.name = 'UnauthorizedError';
        throw err;
      }
    }

    const password = await this.hashPassword(input.newPassword);
    const nextConfig: AuthFileConfig = {
      ...readAuthFileConfig(),
      username,
      passwordHash: password.encoded,
      sessionSecret: randomBytes(32).toString('base64url'),
      updatedAt: new Date().toISOString(),
    };
    writeAuthFileConfig(nextConfig);

    return {
      userId: username,
      username,
    };
  }

  static signSession(session: AuthSession): string {
    const secret = getSessionSecret();
    if (!secret) {
      throw new Error('AGENT_TOWER_SESSION_SECRET is required when auth is enabled');
    }

    const now = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = {
      sub: session.userId,
      username: session.username,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    };
    const body = base64UrlEncode(JSON.stringify(payload));
    return `${body}.${hmac(body, secret)}`;
  }

  static verifySessionToken(token?: string): AuthSession | null {
    const secret = getSessionSecret();
    if (!secret || !token) return null;

    const [body, signature] = token.split('.');
    if (!body || !signature) return null;

    const expectedSignature = hmac(body, secret);
    if (!safeEqualString(signature, expectedSignature)) return null;

    try {
      const payload = JSON.parse(base64UrlDecode(body).toString('utf8')) as Partial<SessionPayload>;
      const now = Math.floor(Date.now() / 1000);
      if (!payload.sub || !payload.username || !payload.exp || payload.exp <= now) {
        return null;
      }
      return {
        userId: payload.sub,
        username: payload.username,
      };
    } catch {
      return null;
    }
  }

  static getSessionFromCookieHeader(cookieHeader?: string): AuthSession | null {
    if (!cookieHeader) return null;

    for (const part of cookieHeader.split(';')) {
      const [rawName, ...rawValue] = part.trim().split('=');
      if (rawName === SESSION_COOKIE_NAME) {
        try {
          return this.verifySessionToken(decodeURIComponent(rawValue.join('=')));
        } catch {
          return null;
        }
      }
    }

    return null;
  }

  static getSessionFromRequest(request: FastifyRequest): AuthSession | null {
    return this.verifySessionToken(request.cookies[SESSION_COOKIE_NAME]);
  }

  static setSessionCookie(reply: FastifyReply, request: FastifyRequest, session: AuthSession): void {
    reply.setCookie(SESSION_COOKIE_NAME, this.signSession(session), {
      httpOnly: true,
      secure: isHttpsRequest(request),
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });
  }

  static clearSessionCookie(reply: FastifyReply, request: FastifyRequest): void {
    reply.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttpsRequest(request),
      sameSite: 'lax',
      path: '/',
    });
  }
}
