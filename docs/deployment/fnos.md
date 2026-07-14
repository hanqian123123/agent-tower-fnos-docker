# fnOS Docker Deployment

This deployment layer is intentionally isolated from application source code.
It builds Agent Tower from the monorepo and runs the compiled server with the
compiled web assets mounted into `dist/web`.

## Build only

```bash
cd /vol2/1000/docker/agent-tower
sudo docker compose -f deploy/fnos/compose.yaml build --no-cache --progress=plain agent-tower
```

The first checkpoint is a clean image build. Stop here if the build fails and
inspect the failing step before starting the container.

## Start after a successful build

```bash
sudo docker compose -f deploy/fnos/compose.yaml up -d --force-recreate
sudo docker logs -f agent-tower
```

Do not run `up` after a failed build. Docker Compose may reuse an older image,
which makes the logs look like the old issue is still present.

## Recommended Update Flow

For a first install from an extracted distributable package, run:

```bash
cd /path/to/extracted/agent-tower
chmod +x deploy/fnos/install.sh
./deploy/fnos/install.sh
```

The installer asks for:

- application install directory
- data directory
- access port

It writes the answers to `deploy/fnos/.env`, copies the app into the selected
install directory, prepares `data`, `workspace`, `projects`, and `config`
subdirectories under the selected data directory, then runs the update script.
The defaults remain:

- app: `/vol2/1000/docker/agent-tower`
- data: `/vol1/1000/appdata/agent-tower-data`
- port: `12580`

For later updates from inside the installed app directory, use:

```bash
cd /vol2/1000/docker/agent-tower
chmod +x deploy/fnos/update.sh
sudo ./deploy/fnos/update.sh
```

The update script creates required data/config directories, stores a small
deployment file backup under `/vol2/docker/agent-tower/backups`, rebuilds the
image, recreates the container, and prints health/runtime checks.

Set `NO_CACHE=0` to reuse Docker build cache:

```bash
sudo env NO_CACHE=0 ./deploy/fnos/update.sh
```

## fnOS Desktop Icon with WatchCow

Agent Tower includes WatchCow labels in `deploy/fnos/compose.yaml`. If WatchCow
is installed on fnOS, it can create a desktop/app-center entry for Agent Tower.

The bundled icon lives at:

```text
deploy/fnos/icons/agent-tower.png
```

The important labels are:

```yaml
watchcow.enable: "true"
watchcow.appname: "${CONTAINER_NAME:-agent-tower}"
watchcow.display_name: "Agent Tower"
watchcow.service_port: "${APP_PORT:-12580}"
watchcow.icon: "file://./icons/agent-tower.png"
```

The compose working directory is `deploy/fnos`, so `file://./icons/agent-tower.png`
resolves to `deploy/fnos/icons/agent-tower.png` inside the installed app
directory.

Docker labels are immutable for an existing container. After changing labels or
replacing the icon file, recreate the container:

```bash
cd /vol2/1000/docker/agent-tower
sudo docker compose --env-file deploy/fnos/.env -f deploy/fnos/compose.yaml up -d --force-recreate
```

Verify the labels that WatchCow reads:

```bash
sudo docker inspect agent-tower --format '
icon={{ index .Config.Labels "watchcow.icon" }}
appname={{ index .Config.Labels "watchcow.appname" }}
display={{ index .Config.Labels "watchcow.display_name" }}
port={{ index .Config.Labels "watchcow.service_port" }}
working_dir={{ index .Config.Labels "com.docker.compose.project.working_dir" }}
'
```

Expected values for the default install:

```text
icon=file://./icons/agent-tower.png
appname=agent-tower
display=Agent Tower
port=12580
working_dir=/vol2/1000/docker/agent-tower/deploy/fnos
```

If WatchCow still shows its default icon, delete the old Agent Tower entry from
WatchCow and let it scan again. To force WatchCow to create a fresh entry for
testing, temporarily change `watchcow.appname` to a new value, recreate the
container, then remove the stale entry.

The deployment source and runtime data paths are controlled by
`deploy/fnos/.env`. Runtime user data lives under the selected data directory:

- `<DATA_ROOT>/data` -> `/data`
- `<DATA_ROOT>/workspace` -> `/workspace`
- `<DATA_ROOT>/projects` -> `/projects`

Agent CLI configuration also lives under the selected data directory by default:

- `<DATA_ROOT>/config` -> `/config`
- Claude Code stores its persisted CLI state under
  `<DATA_ROOT>/config/claude`.

The fnOS container prepares mounted directories as root, then starts Agent Tower
as the non-root `node` user. This is required for Claude Code because
`--dangerously-skip-permissions` is rejected when Claude runs with root/sudo
privileges. The image keeps `/opt/agent-tower` readable by `node` so Prisma can
read the bundled schema during startup.

## Build Options

The compose file exposes build args through environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NPM_REGISTRY` | `https://registry.npmmirror.com` | npm/pnpm package registry |
| `APT_MIRROR` | empty | optional Debian mirror base URL, for example `https://mirrors.tuna.tsinghua.edu.cn/debian` |
| `CLOUDFLARED_VERSION` | `latest` | cloudflared package binary version |
| `INSTALL_CLOUDFLARED` | `0` | set to `1` to download cloudflared for the optional quick tunnel feature |

Examples:

```bash
sudo env INSTALL_CLOUDFLARED=1 ./deploy/fnos/update.sh
sudo env APT_MIRROR=https://mirrors.tuna.tsinghua.edu.cn/debian ./deploy/fnos/update.sh
```

## Runtime Checks

After the container is running, verify the core runtime:

```bash
cd /vol2/1000/docker/agent-tower
sudo docker ps --filter name=agent-tower --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
sudo docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' agent-tower
sudo docker logs --tail=120 agent-tower
```

The compose healthcheck calls `http://127.0.0.1:12580/api/health` from inside the
container. A healthy container means the Node server is reachable, not merely
that Docker started the process.

Verify the tools that agents need:

```bash
sudo docker exec agent-tower sh -lc '
set -eu
echo "--- basic tools ---"
id
echo "HOME=$HOME"
node --version
npm --version
git --version
ssh -V || true

echo "--- agent cli availability ---"
for cmd in codex claude gemini cursor-agent; do
  if command -v "$cmd" >/dev/null 2>&1; then
    echo "$cmd: $(command -v "$cmd")"
    "$cmd" --version || true
  else
    echo "$cmd: NOT_FOUND"
  fi
done

echo "--- mounted dirs ---"
ls -la /data
ls -la /workspace
ls -la /projects
ls -la /config || true
ls -la /config/claude || true
ls -la /home/node/.claude /home/node/.claude.json || true

echo "--- terminal shell ---"
echo "SHELL=$SHELL"
test -x /bin/bash && echo "bash: OK"
'
```

Agent Tower can open in a browser before any AI CLI is available. Agent execution
requires the selected CLI to exist in the container PATH and its auth/config files
to be mounted into the container.

Claude Code CLI is included in the fnOS image. If you use official Claude auth,
login inside the running container:

```bash
sudo docker exec -it agent-tower claude login
```

Agent Tower also supports custom provider settings. In that case, configure the
Claude Code provider in the web UI and keep the generated CLI config under
`/vol2/docker/agent-tower/config/claude`.

## Working Repositories

The compose file always mounts:

- `<DATA_ROOT>/data` -> `/data`
- `<DATA_ROOT>/workspace` -> `/workspace`
- `<DATA_ROOT>/config` -> `/config`
- `<DATA_ROOT>/projects` -> `/projects`

Use paths under `/projects` when creating Agent Tower projects. For example,
`/projects/my-app` maps to
`<DATA_ROOT>/projects/my-app` on fnOS.

If agents need to work on repositories stored outside the appdata directory, add
an extra host mount to `deploy/fnos/compose.yaml`, for example:

```yaml
    volumes:
      - /vol1/1000/appdata/agent-tower-data/data:/data
      - /vol1/1000/appdata/agent-tower-data/workspace:/workspace
      - /vol1/1000/appdata/agent-tower-data/config:/config
      - /vol1/1000/appdata/agent-tower-data/projects:/projects
      - /vol2/1000/projects:/external-projects
```

## Provider Channels vs CLI Auth

Agent Tower provider settings can use custom OpenAI-compatible channels and do
not require `codex login`. `codex login` is only needed when running Codex CLI
sessions inside the container.

## Mobile Access

For LAN mobile access, use:

```text
http://<fnOS-LAN-IP>:12580
```

For example:

```text
http://192.168.3.129:12580
```

Cloudflare Quick Tunnel is a separate optional feature. The fnOS image skips the
`cloudflared` binary download by default so public tunnel instability cannot
block the base app installation. For stable public access, prefer putting Agent
Tower behind your own reverse proxy with app login enabled. If you still want to
use the temporary tunnel button, rebuild with `INSTALL_CLOUDFLARED=1` and verify
it separately:

```bash
sudo docker exec agent-tower sh -lc '
node -e "import(\"cloudflared\").then(() => console.log(\"cloudflared package: OK\")).catch((e) => { console.error(e); process.exit(1); })"
find /opt/agent-tower/node_modules -path "*cloudflared*bin*cloudflared*" -type f -print 2>/dev/null || true
/opt/agent-tower/node_modules/cloudflared/bin/cloudflared --version
'
```

If the package or binary check fails, LAN access and reverse-proxy access still
work. Only the temporary Cloudflare tunnel button is unavailable.
