#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
SRC_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"

prompt_value() {
  name="$1"
  default="$2"
  label="$3"
  eval "current=\${$name:-}"
  if [ -n "$current" ]; then
    eval "$name=\$current"
    return
  fi
  printf "%s [%s]: " "$label" "$default"
  read -r value
  if [ -z "$value" ]; then
    value="$default"
  fi
  eval "$name=\$value"
}

DEFAULT_APP_DIR="${APP_DIR:-/vol2/1000/docker/agent-tower}"
DEFAULT_DATA_ROOT="${DATA_ROOT:-/vol1/1000/appdata/agent-tower-data}"
DEFAULT_APP_PORT="${APP_PORT:-12580}"

if [ -t 0 ]; then
  prompt_value APP_DIR "$DEFAULT_APP_DIR" "Application install directory"
  prompt_value DATA_ROOT "$DEFAULT_DATA_ROOT" "Data directory"
  prompt_value APP_PORT "$DEFAULT_APP_PORT" "Access port"
else
  APP_DIR="$DEFAULT_APP_DIR"
  DATA_ROOT="$DEFAULT_DATA_ROOT"
  APP_PORT="$DEFAULT_APP_PORT"
fi

CONFIG_ROOT="${CONFIG_ROOT:-$DATA_ROOT/config}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"

for path_value in "$APP_DIR" "$DATA_ROOT" "$CONFIG_ROOT" "$BACKUP_DIR"; do
  case "$path_value" in
    *" "*)
      echo "Paths with spaces are not supported by this installer: $path_value"
      echo "Please rerun and choose paths without spaces."
      exit 1
      ;;
  esac
done

case "$APP_PORT" in
  *[!0-9]*|"")
    echo "Access port must be a number."
    exit 1
    ;;
esac

echo "--- Agent Tower fnOS installer ---"
echo "source: $SRC_DIR"
echo "app:    $APP_DIR"
echo "data:   $DATA_ROOT"
echo "config: $CONFIG_ROOT"
echo "port:   $APP_PORT"

write_env() {
  cat > "$APP_DIR/deploy/fnos/.env" <<EOF
APP_DIR=$APP_DIR
DATA_ROOT=$DATA_ROOT
CONFIG_ROOT=$CONFIG_ROOT
BACKUP_DIR=$BACKUP_DIR
APP_PORT=$APP_PORT
NPM_REGISTRY=${NPM_REGISTRY:-https://registry.npmmirror.com}
APT_MIRROR=${APT_MIRROR:-}
CLOUDFLARED_VERSION=${CLOUDFLARED_VERSION:-latest}
INSTALL_CLOUDFLARED=${INSTALL_CLOUDFLARED:-1}
NO_CACHE=${NO_CACHE:-1}
BASE_IMAGE=${BASE_IMAGE:-node:22-bookworm-slim}
SKIP_BASE_PULL=${SKIP_BASE_PULL:-0}
EOF
}

if [ "$SRC_DIR" = "$APP_DIR" ]; then
  echo "--- source already matches install directory; running update only ---"
  write_env
  APP_DIR="$APP_DIR" \
  DATA_ROOT="$DATA_ROOT" \
  CONFIG_ROOT="$CONFIG_ROOT" \
  BACKUP_DIR="$BACKUP_DIR" \
  APP_PORT="$APP_PORT" \
    "$APP_DIR/deploy/fnos/update.sh"
  exit 0
fi

mkdir -p "$APP_DIR" \
  "$BACKUP_DIR" \
  "$DATA_ROOT/data" \
  "$DATA_ROOT/workspace" \
  "$DATA_ROOT/projects" \
  "$CONFIG_ROOT/codex" \
  "$CONFIG_ROOT/claude" \
  "$CONFIG_ROOT/gemini"

stamp="$(date +%Y%m%d%H%M%S)"
if [ -f "$APP_DIR/Dockerfile" ] || [ -f "$APP_DIR/deploy/fnos/compose.yaml" ]; then
  echo "--- backup existing deployment files ---"
  tar -czf "$BACKUP_DIR/fnos-install-backup-$stamp.tgz" \
    -C "$APP_DIR" \
    Dockerfile \
    deploy/fnos/compose.yaml \
    deploy/fnos/entrypoint.sh \
    deploy/fnos/update.sh \
    deploy/fnos/install.sh \
    2>/dev/null || true
fi

copy_file() {
  src="$1"
  dest="$APP_DIR/$1"
  mkdir -p "$(dirname "$dest")"
  cp "$SRC_DIR/$src" "$dest"
}

copy_dir() {
  src="$1"
  dest="$APP_DIR/$1"
  mkdir -p "$(dirname "$dest")"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete "$SRC_DIR/$src/" "$dest/"
  else
    rm -rf "$dest"
    mkdir -p "$dest"
    cp -a "$SRC_DIR/$src/." "$dest/"
  fi
}

echo "--- copy application source ---"
copy_file ".dockerignore"
copy_file ".gitattributes"
copy_file "Dockerfile"
copy_file "package.json"
copy_file "pnpm-lock.yaml"
copy_file "pnpm-workspace.yaml"
copy_file "tsconfig.json"
copy_file "vitest.config.ts"
copy_file "README.md"
copy_file "README.zh-CN.md"
copy_dir "packages/shared"
copy_dir "packages/server"
copy_dir "packages/web"
copy_dir "deploy/fnos"
copy_dir "deploy/docker"
copy_dir "scripts"

chmod +x "$APP_DIR/deploy/fnos/install.sh" \
  "$APP_DIR/deploy/fnos/update.sh" \
  "$APP_DIR/deploy/docker/update.sh" \
  "$APP_DIR/scripts/package-docker-app.sh" \
  2>/dev/null || true

write_env

echo "--- install/update container ---"
APP_DIR="$APP_DIR" \
DATA_ROOT="$DATA_ROOT" \
CONFIG_ROOT="$CONFIG_ROOT" \
BACKUP_DIR="$BACKUP_DIR" \
APP_PORT="$APP_PORT" \
  "$APP_DIR/deploy/fnos/update.sh"
