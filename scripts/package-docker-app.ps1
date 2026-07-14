param(
  [string]$OutputDir = "dist",
  [string]$Name = "agent-tower-docker-app"
)

$ErrorActionPreference = "Stop"

$repo = Resolve-Path (Join-Path $PSScriptRoot "..")
$timestamp = Get-Date -Format "yyyyMMddHHmmss"
$stage = Join-Path $repo "$OutputDir\$Name-$timestamp"
$zip = "$stage.zip"

if (Test-Path $stage) {
  Remove-Item -Recurse -Force $stage
}
New-Item -ItemType Directory -Force $stage | Out-Null

$includePaths = @(
  ".dockerignore",
  ".gitattributes",
  "Dockerfile",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "vitest.config.ts",
  "README.md",
  "README.zh-CN.md",
  "deploy/docker",
  "deploy/fnos",
  "docs/deployment/fnos.md",
  "docs/deployment/public-auth.md",
  "packages/shared",
  "packages/server",
  "packages/web",
  "scripts/hash-password.mjs",
  "scripts/package-docker-app.ps1",
  "scripts/package-docker-app.sh"
)

$excludePatterns = @(
  "deploy/docker/.env",
  "deploy/docker/data/",
  "deploy/docker/workspace/",
  "deploy/docker/projects/",
  "deploy/docker/config/",
  "deploy/docker/backups/",
  "node_modules/",
  "dist/",
  "publish/",
  ".turbo/",
  ".vite/",
  ".cache/",
  "coverage/"
)

$tracked = git -C $repo ls-files --cached --others --exclude-standard
if ($LASTEXITCODE -ne 0) {
  throw "git ls-files failed. Run this script from a Git checkout."
}

foreach ($rel in $tracked) {
  $normalized = $rel -replace "\\", "/"
  $included = $false
  foreach ($include in $includePaths) {
    $prefix = $include -replace "\\", "/"
    if ($normalized -eq $prefix -or $normalized.StartsWith("$prefix/")) {
      $included = $true
      break
    }
  }
  if (-not $included) {
    continue
  }

  $excluded = $false
  foreach ($pattern in $excludePatterns) {
    if ($pattern.EndsWith("/")) {
      if ($normalized.StartsWith($pattern) -or $normalized.Contains("/$pattern")) {
        $excluded = $true
        break
      }
    } elseif ($normalized -eq $pattern) {
      $excluded = $true
      break
    }
  }
  if ($excluded) {
    continue
  }

  $src = Join-Path $repo $rel
  if (-not (Test-Path -LiteralPath $src -PathType Leaf)) {
    continue
  }

  $dest = Join-Path $stage $rel
  New-Item -ItemType Directory -Force (Split-Path $dest -Parent) | Out-Null
  Copy-Item -LiteralPath $src -Destination $dest -Force
}

$readme = Join-Path $stage "README-DOCKER-APP.zh-CN.md"
Copy-Item -LiteralPath (Join-Path $repo "deploy/docker/README.zh-CN.md") -Destination $readme -Force

if (Test-Path $zip) {
  Remove-Item -Force $zip
}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  $stagePrefix = (Resolve-Path $stage).Path.TrimEnd("\", "/") + [System.IO.Path]::DirectorySeparatorChar
  Get-ChildItem -LiteralPath $stage -Recurse -File | ForEach-Object {
    $relative = $_.FullName.Substring($stagePrefix.Length) -replace "\\", "/"
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $relative) | Out-Null
  }
} finally {
  $archive.Dispose()
}

Write-Host "Docker app package created:"
Write-Host $zip
