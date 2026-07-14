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
CONTAINER_NAME="${CONTAINER_NAME:-$(basename "$APP_DIR")}"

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
echo "name:   $CONTAINER_NAME"

write_env() {
  env_file="$APP_DIR/deploy/fnos/.env"
  env_source="${PRESERVED_ENV_FILE:-$env_file}"

  get_setting() {
    key="$1"
    default="$2"
    eval "current=\${$key:-}"
    if [ -n "$current" ]; then
      printf '%s' "$current"
      return
    fi
    if [ -f "$env_source" ]; then
      line="$(grep -m1 "^$key=" "$env_source" || true)"
      if [ -n "$line" ]; then
        printf '%s' "${line#*=}"
        return
      fi
    fi
    printf '%s' "$default"
  }

  NPM_REGISTRY_VALUE="$(get_setting NPM_REGISTRY "https://registry.npmmirror.com")"
  APT_MIRROR_VALUE="$(get_setting APT_MIRROR "")"
  CLOUDFLARED_VERSION_VALUE="$(get_setting CLOUDFLARED_VERSION "latest")"
  INSTALL_CLOUDFLARED_VALUE="$(get_setting INSTALL_CLOUDFLARED "0")"
  NO_CACHE_VALUE="$(get_setting NO_CACHE "1")"
  BASE_IMAGE_VALUE="$(get_setting BASE_IMAGE "node:22-bookworm-slim")"
  SKIP_BASE_PULL_VALUE="$(get_setting SKIP_BASE_PULL "0")"
  AUTH_ENABLED_VALUE="$(get_setting AGENT_TOWER_AUTH_ENABLED "0")"
  AUTH_USERNAME_VALUE="$(get_setting AGENT_TOWER_AUTH_USERNAME "admin")"
  AUTH_PASSWORD_HASH_VALUE="$(get_setting AGENT_TOWER_AUTH_PASSWORD_HASH "")"
  SESSION_SECRET_VALUE="$(get_setting AGENT_TOWER_SESSION_SECRET "")"

  cat > "$APP_DIR/deploy/fnos/.env" <<EOF
APP_DIR=$APP_DIR
DATA_ROOT=$DATA_ROOT
CONFIG_ROOT=$CONFIG_ROOT
BACKUP_DIR=$BACKUP_DIR
APP_PORT=$APP_PORT
CONTAINER_NAME=$CONTAINER_NAME
NPM_REGISTRY=$NPM_REGISTRY_VALUE
APT_MIRROR=$APT_MIRROR_VALUE
CLOUDFLARED_VERSION=$CLOUDFLARED_VERSION_VALUE
INSTALL_CLOUDFLARED=$INSTALL_CLOUDFLARED_VALUE
NO_CACHE=$NO_CACHE_VALUE
BASE_IMAGE=$BASE_IMAGE_VALUE
SKIP_BASE_PULL=$SKIP_BASE_PULL_VALUE
AGENT_TOWER_AUTH_ENABLED=$AUTH_ENABLED_VALUE
AGENT_TOWER_AUTH_USERNAME=$AUTH_USERNAME_VALUE
AGENT_TOWER_AUTH_PASSWORD_HASH=$AUTH_PASSWORD_HASH_VALUE
AGENT_TOWER_SESSION_SECRET=$SESSION_SECRET_VALUE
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
  CONTAINER_NAME="$CONTAINER_NAME" \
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
PRESERVED_ENV_FILE=""
if [ -f "$APP_DIR/deploy/fnos/.env" ]; then
  PRESERVED_ENV_FILE="$BACKUP_DIR/fnos-env-$stamp.env"
  cp "$APP_DIR/deploy/fnos/.env" "$PRESERVED_ENV_FILE"
fi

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
CONTAINER_NAME="$CONTAINER_NAME" \
  "$APP_DIR/deploy/fnos/update.sh"
