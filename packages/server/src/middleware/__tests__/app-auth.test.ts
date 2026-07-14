import fastifyCookie from '@fastify/cookie';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appAuthHook } from '../app-auth.js';

const ENV_KEYS = [
  'AGENT_TOWER_AUTH_ENABLED',
  'AGENT_TOWER_AUTH_USERNAME',
  'AGENT_TOWER_AUTH_PASSWORD_HASH',
  'AGENT_TOWER_SESSION_SECRET',
] as const;

type EnvKey = typeof ENV_KEYS[number];

const originalEnv = new Map<EnvKey, string | undefined>();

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
});

describe('appAuthHook', () => {
  it('allows the credentials route through so first-time setup can be handled by the route', async () => {
    process.env.AGENT_TOWER_AUTH_ENABLED = '1';

    const app = Fastify();
    await app.register(fastifyCookie);
    app.addHook('onRequest', appAuthHook);
    app.put('/api/auth/credentials', async () => ({ reached: true }));

    const response = await app.inject({
      method: 'PUT',
      url: '/api/auth/credentials',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ reached: true });

    await app.close();
  });

  it('still rejects protected API routes when authentication is enabled', async () => {
    process.env.AGENT_TOWER_AUTH_ENABLED = '1';
    process.env.AGENT_TOWER_AUTH_PASSWORD_HASH = 'scrypt:salt:hash';
    process.env.AGENT_TOWER_SESSION_SECRET = 'secret';

    const app = Fastify();
    await app.register(fastifyCookie);
    app.addHook('onRequest', appAuthHook);
    app.get('/api/projects', async () => ({ reached: true }));

    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: 'Unauthorized',
      message: 'Login required',
    });

    await app.close();
  });

  it('allows public auth and login routes when query strings are present', async () => {
    process.env.AGENT_TOWER_AUTH_ENABLED = '1';

    const app = Fastify();
    await app.register(fastifyCookie);
    app.addHook('onRequest', appAuthHook);
    app.get('/api/auth/me', async () => ({ reached: 'me' }));
    app.get('/login', async () => 'login');

    const meResponse = await app.inject({
      method: 'GET',
      url: '/api/auth/me?cache=123',
    });
    const loginResponse = await app.inject({
      method: 'GET',
      url: '/login?redirect=%2Fsettings%2Faccount',
      headers: { accept: 'text/html' },
    });

    expect(meResponse.statusCode).toBe(200);
    expect(meResponse.json()).toEqual({ reached: 'me' });
    expect(loginResponse.statusCode).toBe(200);

    await app.close();
  });
});
