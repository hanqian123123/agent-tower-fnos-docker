#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
APP_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker/compose.yaml}"
NO_CACHE="${NO_CACHE:-1}"

cd "$APP_DIR"

if [ ! -f "$SCRIPT_DIR/.env" ] && [ -f "$SCRIPT_DIR/.env.example" ]; then
  cp "$SCRIPT_DIR/.env.example" "$SCRIPT_DIR/.env"
fi

mkdir -p "$SCRIPT_DIR/data" \
  "$SCRIPT_DIR/workspace" \
  "$SCRIPT_DIR/projects" \
  "$SCRIPT_DIR/config/codex" \
  "$SCRIPT_DIR/config/claude" \
  "$SCRIPT_DIR/config/gemini" \
  "$SCRIPT_DIR/backups"

stamp="$(date +%Y%m%d%H%M%S)"
tar -czf "$SCRIPT_DIR/backups/docker-deploy-$stamp.tgz" \
  Dockerfile \
  "$COMPOSE_FILE" \
  deploy/docker/.env.example \
  deploy/docker/update.sh \
  deploy/fnos/entrypoint.sh \
  2>/dev/null || true

build_flags=""
if [ "$NO_CACHE" = "1" ]; then
  build_flags="--no-cache"
fi

echo "--- build agent-tower ---"
docker compose --env-file "$SCRIPT_DIR/.env" --progress plain -f "$COMPOSE_FILE" build $build_flags agent-tower

echo "--- start agent-tower ---"
docker compose --env-file "$SCRIPT_DIR/.env" -f "$COMPOSE_FILE" up -d --force-recreate

echo "--- status ---"
docker ps --filter name=agent-tower --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'

echo "--- health ---"
docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' agent-tower || true

echo "--- runtime checks ---"
docker exec agent-tower sh -lc '
set -eu
echo "processes:"
ps -eo user,pid,ppid,args | grep -E "node dist/cli|tini" | grep -v grep || true
echo "tools:"
codex --version
claude --version
test -r /opt/agent-tower/prisma/schema.prisma && echo "schema readable: OK"
'

echo
echo "Agent Tower is available at: http://127.0.0.1:${AGENT_TOWER_PORT:-12580}"
