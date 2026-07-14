# Public Reverse Proxy Auth

Enable the built-in single-user login before exposing Agent Tower through a public reverse proxy.

The auth layer protects the SPA, REST API, and Socket.IO terminal channels. Static assets and `/api/health` stay public so Docker health checks continue to work.

## Generate Credentials

Generate a password hash:

```bash
node scripts/hash-password.mjs 'your-strong-password'
```

Generate a session secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Enable Auth

Edit `deploy/docker/.env` or `deploy/fnos/.env` in the installed app directory:

```env
AGENT_TOWER_AUTH_ENABLED=1
AGENT_TOWER_AUTH_USERNAME=admin
AGENT_TOWER_AUTH_PASSWORD_HASH=scrypt:...
AGENT_TOWER_SESSION_SECRET=...
```

Restart:

```bash
./deploy/docker/update.sh
```

For fnOS:

```bash
./deploy/fnos/update.sh
```

## Reverse Proxy Notes

Forward these headers so secure cookies work correctly behind HTTPS:

```text
X-Forwarded-Proto: https
X-Forwarded-Host: <public-host>
Host: <public-host>
Upgrade: $http_upgrade
Connection: upgrade
```

Use HTTPS on the public side. The login session cookie is HttpOnly and SameSite=Lax, and it is marked Secure when Agent Tower sees `X-Forwarded-Proto: https`.
