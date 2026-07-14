#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"

if [ -f "$SCRIPT_DIR/.env" ]; then
  set -a
  . "$SCRIPT_DIR/.env"
  set +a
fi

APP_DIR="${APP_DIR:-/vol2/1000/docker/agent-tower}"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/fnos/compose.yaml}"
DATA_ROOT="${DATA_ROOT:-/vol1/1000/appdata/agent-tower-data}"
CONFIG_ROOT="${CONFIG_ROOT:-$DATA_ROOT/config}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
APP_PORT="${APP_PORT:-12580}"
CONTAINER_NAME="${CONTAINER_NAME:-$(basename "$APP_DIR")}"
NO_CACHE="${NO_CACHE:-1}"
BASE_IMAGE="${BASE_IMAGE:-node:22-bookworm-slim}"
SKIP_BASE_PULL="${SKIP_BASE_PULL:-0}"

cd "$APP_DIR"

if [ ! -f "$SCRIPT_DIR/.env" ]; then
  cat > "$SCRIPT_DIR/.env" <<EOF
APP_DIR=$APP_DIR
DATA_ROOT=$DATA_ROOT
CONFIG_ROOT=$CONFIG_ROOT
BACKUP_DIR=$BACKUP_DIR
APP_PORT=$APP_PORT
CONTAINER_NAME=$CONTAINER_NAME
NPM_REGISTRY=${NPM_REGISTRY:-https://registry.npmmirror.com}
APT_MIRROR=${APT_MIRROR:-}
CLOUDFLARED_VERSION=${CLOUDFLARED_VERSION:-latest}
INSTALL_CLOUDFLARED=${INSTALL_CLOUDFLARED:-0}
NO_CACHE=$NO_CACHE
BASE_IMAGE=$BASE_IMAGE
SKIP_BASE_PULL=$SKIP_BASE_PULL
AGENT_TOWER_AUTH_ENABLED=${AGENT_TOWER_AUTH_ENABLED:-0}
AGENT_TOWER_AUTH_USERNAME=${AGENT_TOWER_AUTH_USERNAME:-admin}
AGENT_TOWER_AUTH_PASSWORD_HASH=${AGENT_TOWER_AUTH_PASSWORD_HASH:-}
AGENT_TOWER_SESSION_SECRET=${AGENT_TOWER_SESSION_SECRET:-}
EOF
fi

mkdir -p "$BACKUP_DIR" \
  "$DATA_ROOT/data" \
  "$DATA_ROOT/workspace" \
  "$DATA_ROOT/projects" \
  "$CONFIG_ROOT/codex" \
  "$CONFIG_ROOT/claude" \
  "$CONFIG_ROOT/gemini"

stamp="$(date +%Y%m%d%H%M%S)"
tar -czf "$BACKUP_DIR/fnos-deploy-$stamp.tgz" \
  Dockerfile \
  "$COMPOSE_FILE" \
  deploy/fnos/entrypoint.sh \
  2>/dev/null || true

build_flags=""
if [ "$NO_CACHE" = "1" ]; then
  build_flags="--no-cache"
fi

if [ "$SKIP_BASE_PULL" != "1" ]; then
  echo "--- pull base image: $BASE_IMAGE ---"
  sudo docker pull "$BASE_IMAGE" || echo "base image pull failed; continuing to build retry path"
fi

echo "--- build agent-tower ---"
if ! sudo docker compose --env-file "$SCRIPT_DIR/.env" --progress plain -f "$COMPOSE_FILE" build $build_flags agent-tower; then
  echo "--- BuildKit build failed; retry with classic docker builder ---"
  sudo env DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 \
    docker compose --env-file "$SCRIPT_DIR/.env" --progress plain -f "$COMPOSE_FILE" build $build_flags agent-tower
fi

echo "--- start agent-tower ---"
sudo docker compose --env-file "$SCRIPT_DIR/.env" -f "$COMPOSE_FILE" up -d --force-recreate

echo "--- status ---"
sudo docker ps --filter name="$CONTAINER_NAME" --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'

echo "--- health ---"
sudo docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$CONTAINER_NAME" || true

echo "--- runtime checks ---"
sudo docker exec "$CONTAINER_NAME" sh -lc '
set -eu
echo "processes:"
ps -eo user,pid,ppid,args | grep -E "node dist/cli|tini" | grep -v grep || true
echo "tools:"
codex --version
claude --version
test -r /opt/agent-tower/prisma/schema.prisma && echo "schema readable: OK"
'

echo "--- logs ---"
sudo docker logs --tail=80 "$CONTAINER_NAME"

echo
echo "Agent Tower is available at: http://<fnOS-LAN-IP>:$APP_PORT"
