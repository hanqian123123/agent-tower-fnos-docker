import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AuthService } from '../services/auth.service.js';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const credentialsSchema = z.object({
  currentPassword: z.string().optional(),
  username: z.string().trim().min(1).max(80),
  newPassword: z.string().min(8).max(256),
});

export async function authRoutes(app: FastifyInstance) {
  app.get('/auth/me', async (request) => {
    const session = AuthService.getSessionFromRequest(request);
    return {
      ...AuthService.getPublicStatus(),
      authenticated: !!session,
      user: session,
    };
  });

  app.post('/auth/login', async (request, reply) => {
    if (!AuthService.isEnabled()) {
      return {
        ...AuthService.getPublicStatus(),
        authenticated: true,
        user: null,
      };
    }

    const configError = AuthService.getConfigError();
    if (configError) {
      return reply.code(503).send({
        error: 'Authentication is not configured',
        message: configError,
      });
    }

    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid request',
        message: 'Username and password are required',
      });
    }

    const ok = await AuthService.verifyPassword(parsed.data.username, parsed.data.password);
    if (!ok) {
      return reply.code(401).send({
        error: 'Unauthorized',
        message: 'Invalid username or password',
      });
    }

    const session = {
      userId: parsed.data.username,
      username: parsed.data.username,
    };
    AuthService.setSessionCookie(reply, request, session);

    return {
      ...AuthService.getPublicStatus(),
      authenticated: true,
      user: session,
    };
  });

  app.post('/auth/logout', async (request, reply) => {
    AuthService.clearSessionCookie(reply, request);
    return {
      ...AuthService.getPublicStatus(),
      authenticated: false,
      user: null,
    };
  });

  app.put('/auth/credentials', async (request, reply) => {
    const session = AuthService.getSessionFromRequest(request);
    if (AuthService.isEnabled() && !session) {
      return reply.code(401).send({
        error: 'Unauthorized',
        message: 'Login required',
      });
    }

    const parsed = credentialsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid request',
        message: 'Username and a new password of at least 8 characters are required',
      });
    }

    try {
      const nextSession = await AuthService.updateCredentials(parsed.data);
      AuthService.setSessionCookie(reply, request, nextSession);
      return {
        ...AuthService.getPublicStatus(),
        authenticated: true,
        user: nextSession,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update credentials';
      if (err instanceof Error && err.name === 'UnauthorizedError') {
        return reply.code(401).send({
          error: 'Unauthorized',
          message,
        });
      }
      return reply.code(400).send({
        error: 'Invalid request',
        message,
      });
    }
  });
}
