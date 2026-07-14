#!/bin/sh
set -eu

OUTPUT_DIR="${OUTPUT_DIR:-dist}"
NAME="${NAME:-agent-tower-docker-app}"

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
STAMP="$(date +%Y%m%d%H%M%S)"
STAGE="$REPO/$OUTPUT_DIR/$NAME-$STAMP"
ARCHIVE="$STAGE.tar.gz"

rm -rf "$STAGE"
mkdir -p "$STAGE"

cd "$REPO"

git ls-files --cached --others --exclude-standard | while IFS= read -r rel; do
  case "$rel" in
    .dockerignore|.gitattributes|Dockerfile|package.json|pnpm-lock.yaml|pnpm-workspace.yaml|tsconfig.json|vitest.config.ts|README.md|README.zh-CN.md|deploy/docker/*|deploy/fnos/*|docs/deployment/fnos.md|docs/deployment/public-auth.md|packages/shared/*|packages/server/*|packages/web/*|scripts/hash-password.mjs|scripts/package-docker-app.ps1|scripts/package-docker-app.sh)
      ;;
    *)
      continue
      ;;
  esac

  case "$rel" in
    deploy/docker/.env|deploy/docker/data/*|deploy/docker/workspace/*|deploy/docker/projects/*|deploy/docker/config/*|deploy/docker/backups/*|*/node_modules/*|*/dist/*|*/publish/*|*/.turbo/*|*/.vite/*|*/.cache/*|*/coverage/*)
      continue
      ;;
  esac

  [ -f "$rel" ] || continue
  mkdir -p "$STAGE/$(dirname "$rel")"
  cp "$rel" "$STAGE/$rel"
done

cp deploy/docker/README.zh-CN.md "$STAGE/README-DOCKER-APP.zh-CN.md"

tar -czf "$ARCHIVE" -C "$(dirname "$STAGE")" "$(basename "$STAGE")"

echo "Docker app package created:"
echo "$ARCHIVE"
