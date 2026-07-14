import { existsSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from './auth.service.js';

const ENV_KEYS = [
  'AGENT_TOWER_AUTH_ENABLED',
  'AGENT_TOWER_AUTH_USERNAME',
  'AGENT_TOWER_AUTH_PASSWORD_HASH',
  'AGENT_TOWER_SESSION_SECRET',
  'AGENT_TOWER_DATA_DIR',
] as const;

type EnvKey = typeof ENV_KEYS[number];

const originalEnv = new Map<EnvKey, string | undefined>();
const tempRoots: string[] = [];

function makeTempRoot(): string {
  const root = path.join(os.tmpdir(), `agent-tower-auth-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  tempRoots.push(root);
  return root;
}

function getAuthConfigPath(): string {
  return path.join(process.env.AGENT_TOWER_DATA_DIR!, 'auth.json');
}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    originalEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  originalEnv.clear();

  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('AuthService', () => {
  it('verifies credentials from environment configuration', async () => {
    const password = await AuthService.hashPassword('current-pass');
    process.env.AGENT_TOWER_AUTH_ENABLED = '1';
    process.env.AGENT_TOWER_AUTH_USERNAME = 'YVAN';
    process.env.AGENT_TOWER_AUTH_PASSWORD_HASH = password.encoded;
    process.env.AGENT_TOWER_SESSION_SECRET = 'test-secret';

    expect(AuthService.isEnabled()).toBe(true);
    expect(AuthService.isConfigured()).toBe(true);
    expect(AuthService.getPublicStatus()).toMatchObject({
      enabled: true,
      configured: true,
      username: 'YVAN',
    });
    await expect(AuthService.verifyPassword('YVAN', 'current-pass')).resolves.toBe(true);
    await expect(AuthService.verifyPassword('YVAN', 'wrong-pass')).resolves.toBe(false);
  });

  it('persists updated credentials to auth.json and lets file config override env config', async () => {
    const envPassword = await AuthService.hashPassword('old-pass');
    process.env.AGENT_TOWER_AUTH_ENABLED = '1';
    process.env.AGENT_TOWER_AUTH_USERNAME = 'env-user';
    process.env.AGENT_TOWER_AUTH_PASSWORD_HASH = envPassword.encoded;
    process.env.AGENT_TOWER_SESSION_SECRET = 'env-secret';
    process.env.AGENT_TOWER_DATA_DIR = makeTempRoot();

    const nextSession = await AuthService.updateCredentials({
      currentPassword: 'old-pass',
      username: 'file-user',
      newPassword: 'new-pass-123',
    });

    expect(nextSession).toEqual({
      userId: 'file-user',
      username: 'file-user',
    });
    expect(AuthService.getPublicStatus().username).toBe('file-user');
    await expect(AuthService.verifyPassword('file-user', 'new-pass-123')).resolves.toBe(true);
    await expect(AuthService.verifyPassword('env-user', 'old-pass')).resolves.toBe(false);

    const configPath = getAuthConfigPath();
    expect(existsSync(configPath)).toBe(true);
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as {
      username: string;
      passwordHash: string;
      sessionSecret: string;
      updatedAt: string;
    };
    expect(config.username).toBe('file-user');
    expect(config.passwordHash).toMatch(/^scrypt:/);
    expect(config.sessionSecret).toBeTruthy();
    expect(config.updatedAt).toBeTruthy();
  });

  it('rejects credential updates when the current password is wrong', async () => {
    const password = await AuthService.hashPassword('right-pass');
    process.env.AGENT_TOWER_AUTH_USERNAME = 'admin';
    process.env.AGENT_TOWER_AUTH_PASSWORD_HASH = password.encoded;
    process.env.AGENT_TOWER_SESSION_SECRET = 'test-secret';
    process.env.AGENT_TOWER_DATA_DIR = makeTempRoot();

    await expect(AuthService.updateCredentials({
      currentPassword: 'wrong-pass',
      username: 'next-admin',
      newPassword: 'new-pass-123',
    })).rejects.toMatchObject({
      name: 'UnauthorizedError',
      message: 'Current password is incorrect',
    });

    expect(existsSync(getAuthConfigPath())).toBe(false);
  });
});
