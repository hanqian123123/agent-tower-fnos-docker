#!/bin/sh
set -eu

APP_USER="${AGENT_TOWER_RUN_USER:-node}"
APP_GROUP="${AGENT_TOWER_RUN_GROUP:-node}"
APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"

mkdir -p /data /workspace /projects /config/codex /config/claude /config/gemini
mkdir -p /config/claude/.claude
mkdir -p "$APP_HOME"

if [ -e /root/.claude ] && [ ! -L /root/.claude ]; then
  cp -a /root/.claude/. /config/claude/.claude/ 2>/dev/null || true
fi
if [ -e /root/.claude.json ] && [ ! -L /root/.claude.json ]; then
  if [ ! -e /config/claude/.claude.json ]; then
    cp -a /root/.claude.json /config/claude/.claude.json
  fi
fi

rm -rf "$APP_HOME/.claude"
ln -sfn /config/claude/.claude "$APP_HOME/.claude"
rm -f "$APP_HOME/.claude.json"
ln -sfn /config/claude/.claude.json "$APP_HOME/.claude.json"

chown -R "$APP_USER:$APP_GROUP" /data /workspace /config "$APP_HOME" 2>/dev/null || true
chown "$APP_USER:$APP_GROUP" /projects 2>/dev/null || true
chown -h "$APP_USER:$APP_GROUP" "$APP_HOME/.claude" "$APP_HOME/.claude.json" 2>/dev/null || true

exec gosu "$APP_USER:$APP_GROUP" tini -- "$@"
