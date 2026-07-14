# Agent Tower Docker 应用包

这个目录是通用 Docker 部署入口，适合发给朋友在 Linux、NAS、fnOS、群晖、Unraid 等环境中使用。

## 要求

- Docker
- Docker Compose v2
- 能访问 npm registry 和 Debian apt 源

## 快速启动

在项目根目录执行：

```bash
chmod +x deploy/docker/update.sh
./deploy/docker/update.sh
```

启动后访问：

```text
http://<机器IP>:12580
```

## fnOS 一键安装

如果目标设备是 fnOS，推荐运行：

```bash
chmod +x deploy/fnos/install.sh
./deploy/fnos/install.sh
```

脚本会询问三个值：

- 应用安装目录，默认 `/vol2/1000/docker/agent-tower`
- 数据存放目录，默认 `/vol1/1000/appdata/agent-tower-data`
- 访问端口，默认 `12580`

CLI 配置会放在数据目录的 `config` 子目录。安装脚本会复制源码、创建目录、备份旧部署文件，然后构建并启动容器。

## 打包给朋友

Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/package-docker-app.ps1
```

Linux/macOS:

```bash
chmod +x scripts/package-docker-app.sh
./scripts/package-docker-app.sh
```

脚本只打包 Docker 构建需要的源码和部署文件，不包含 `deploy/docker/data`、`deploy/docker/config` 等运行数据。

首次运行会自动创建：

- `deploy/docker/data`：数据库、对话、日志等应用数据
- `deploy/docker/projects`：建议放真实项目
- `deploy/docker/workspace`：工作区数据
- `deploy/docker/config`：Codex、Claude 等 CLI 配置
- `deploy/docker/backups`：部署文件备份

## 配置端口和网络源

首次运行会从 `.env.example` 生成 `deploy/docker/.env`。可按需修改：

```env
AGENT_TOWER_PORT=12580
NPM_REGISTRY=https://registry.npmmirror.com
APT_MIRROR=
CLOUDFLARED_VERSION=latest
INSTALL_CLOUDFLARED=0
NO_CACHE=1
AGENT_TOWER_AUTH_ENABLED=0
AGENT_TOWER_AUTH_USERNAME=admin
AGENT_TOWER_AUTH_PASSWORD_HASH=
AGENT_TOWER_SESSION_SECRET=
```

临时 Cloudflare 隧道默认不安装，避免下载 cloudflared 时拖慢或卡住构建。如需启用：

```bash
INSTALL_CLOUDFLARED=1 ./deploy/docker/update.sh
```

如果想复用 Docker 构建缓存：

```bash
NO_CACHE=0 ./deploy/docker/update.sh
```

## 验证

```bash
docker ps --filter name=agent-tower
docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' agent-tower
docker logs --tail=120 agent-tower
```

验证 CLI：

```bash
docker exec agent-tower sh -lc '
codex --version
claude --version
test -r /opt/agent-tower/prisma/schema.prisma && echo "schema readable: OK"
'
```

## Claude Code

镜像内已包含 Claude Code CLI。容器会以非 root 的 `node` 用户启动 Agent Tower，避免 Claude Code 在 root 下拒绝 `--dangerously-skip-permissions`。

Claude 配置持久化在：

```text
deploy/docker/config/claude
```

## Codex

镜像内已包含 Codex CLI。Codex 配置持久化在：

```text
deploy/docker/config/codex
```

## 数据备份

至少备份这些目录：

```text
deploy/docker/data
deploy/docker/projects
deploy/docker/config
```

## 停止和重启

```bash
docker compose --env-file deploy/docker/.env -f deploy/docker/compose.yaml down
docker compose --env-file deploy/docker/.env -f deploy/docker/compose.yaml up -d
```
