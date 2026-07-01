FROM node:22-bookworm-slim AS build

ARG APT_MIRROR=
ARG NPM_REGISTRY=https://registry.npmmirror.com
ARG CLOUDFLARED_VERSION=latest
ARG INSTALL_CLOUDFLARED=1
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY} \
    NPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    npm_config_registry=${NPM_REGISTRY} \
    PNPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    PNPM_CONFIG_STRICT_DEP_BUILDS=false \
    PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false

WORKDIR /app
RUN if [ -n "$APT_MIRROR" ]; then \
    sed -i "s|http://deb.debian.org/debian|$APT_MIRROR|g; s|http://deb.debian.org/debian-security|$APT_MIRROR-security|g" /etc/apt/sources.list.d/debian.sources; \
  fi \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.9.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vitest.config.ts README.md README.zh-CN.md ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/server/package.json packages/server/tsconfig.json ./packages/server/
COPY packages/web/package.json packages/web/tsconfig*.json packages/web/vite.config.ts packages/web/index.html packages/web/components.json ./packages/web/

RUN pnpm --filter @agent-tower/shared --filter @agent-tower/server --filter web install --frozen-lockfile --ignore-scripts --network-concurrency=4 --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 --config.strict-dep-builds=false

COPY packages/shared ./packages/shared
COPY packages/server ./packages/server
COPY packages/web ./packages/web

RUN pnpm rebuild esbuild @prisma/engines @prisma/client prisma @shitiandmw/node-pty \
  && pnpm --filter @agent-tower/shared build \
  && pnpm --filter @agent-tower/server build \
  && pnpm --filter web build

RUN pnpm --filter @agent-tower/server deploy --prod --legacy --ignore-scripts /opt/agent-tower \
  && cp -R packages/server/dist /opt/agent-tower/dist \
  && cp -R packages/server/prisma /opt/agent-tower/prisma \
  && mkdir -p /opt/agent-tower/dist/web \
  && cp -R packages/web/dist/. /opt/agent-tower/dist/web/ \
  && cd /opt/agent-tower \
  && if [ "$INSTALL_CLOUDFLARED" = "1" ]; then \
    (node node_modules/cloudflared/lib/cloudflared.js bin install "$CLOUDFLARED_VERSION" \
    && chmod +x node_modules/cloudflared/bin/cloudflared \
    && node_modules/cloudflared/bin/cloudflared --version \
    || echo "cloudflared binary install skipped"); \
  else \
    echo "cloudflared binary install disabled"; \
  fi \
  && AGENT_TOWER_DATABASE_URL=file:/tmp/agent-tower-generate.db node node_modules/prisma/build/index.js generate --schema=prisma/schema.prisma \
  && node -e "require('@prisma/client')"

FROM node:22-bookworm-slim AS runtime

ARG APT_MIRROR=
ARG NPM_REGISTRY=https://registry.npmmirror.com
ENV NODE_ENV=production \
    AGENT_TOWER_CONTAINER=1 \
    AGENT_TOWER_HOST=0.0.0.0 \
    AGENT_TOWER_PORT=12580 \
    AGENT_TOWER_DATA_DIR=/data \
    AGENT_TOWER_WEB_DIR=web \
    HOME=/home/node \
    SHELL=/bin/bash \
    NPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    npm_config_registry=${NPM_REGISTRY}

RUN if [ -n "$APT_MIRROR" ]; then \
    sed -i "s|http://deb.debian.org/debian|$APT_MIRROR|g; s|http://deb.debian.org/debian-security|$APT_MIRROR-security|g" /etc/apt/sources.list.d/debian.sources; \
  fi \
  && apt-get update \
  && apt-get install -y --no-install-recommends bash ca-certificates git gosu openssh-client openssl tini \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g --include=optional --registry=${NPM_REGISTRY} --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 @openai/codex@0.142.1 "@openai/codex-linux-x64@npm:@openai/codex@0.142.1-linux-x64" \
  && codex --version

RUN npm install -g --include=optional --registry=${NPM_REGISTRY} --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 @anthropic-ai/claude-code@2.1.196 @anthropic-ai/claude-code-linux-x64@2.1.196 \
  && claude --version

WORKDIR /opt/agent-tower
COPY --from=build /opt/agent-tower ./
COPY deploy/fnos/entrypoint.sh /usr/local/bin/agent-tower-fnos-entrypoint

RUN sed -i 's/\r$//' /usr/local/bin/agent-tower-fnos-entrypoint \
  && chmod +x /usr/local/bin/agent-tower-fnos-entrypoint \
  && mkdir -p /data /workspace /projects /config \
  && chown -R node:node /opt/agent-tower /home/node \
  && chmod -R a+rX /opt/agent-tower

VOLUME ["/data", "/workspace", "/projects", "/config"]
EXPOSE 12580

ENTRYPOINT ["agent-tower-fnos-entrypoint"]
CMD ["node", "dist/cli.js"]
