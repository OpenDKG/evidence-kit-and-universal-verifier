$ErrorActionPreference = "Stop"

$RepoUrl = "https://github.com/OpenDKG/evidence-kit-and-universal-verifier.git"
$InstallRoot = Join-Path $env:LOCALAPPDATA "dkg-verify"
$RepoDir = Join-Path $InstallRoot "repo"
$BinDir = Join-Path $InstallRoot "bin"

function Require-Command($Name, $Hint) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    Write-Error "$Name is required. $Hint"
  }
}

Require-Command "git" "Install Git from https://git-scm.com/download/win"
Require-Command "node" "Install Node.js 22+ from https://nodejs.org/"

$NodeMajor = [int]((node -p "process.versions.node.split('.')[0]").Trim())
if ($NodeMajor -lt 22) {
  Write-Error "Node.js 22 or newer is required (found v$NodeMajor)."
}

New-Item -ItemType Directory -Force -Path $InstallRoot | Out-Null
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

if (Test-Path (Join-Path $RepoDir ".git")) {
  Write-Host "Updating Evidence Kit & Universal Verifier in $RepoDir..."
  git -C $RepoDir fetch --depth 1 origin main
  git -C $RepoDir reset --hard origin/main
} else {
  Write-Host "Cloning Evidence Kit & Universal Verifier into $RepoDir..."
  git clone --depth 1 $RepoUrl $RepoDir
}

Push-Location $RepoDir
try {
  if (Get-Command pnpm -ErrorAction SilentlyContinue) {
    pnpm install --frozen-lockfile
    pnpm build
  } elseif (Get-Command corepack -ErrorAction SilentlyContinue) {
    corepack enable | Out-Null
    corepack pnpm install --frozen-lockfile
    corepack pnpm build
  } else {
    npx -y pnpm@11 install --frozen-lockfile
    npx -y pnpm@11 build
  }
} finally {
  Pop-Location
}

$CliEntry = Join-Path $RepoDir "packages\cli\dist\index.js"
$CmdWrapper = Join-Path $BinDir "dkg-verify.cmd"
"@echo off`r`nnode `"$CliEntry`" %*`r`n" | Set-Content -Path $CmdWrapper -Encoding ASCII

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not $UserPath) { $UserPath = "" }
$Segments = $UserPath.Split(";") | Where-Object { $_ -ne "" }
if ($Segments -notcontains $BinDir) {
  $NewPath = ($Segments + $BinDir) -join ";"
  [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
  $env:Path = "$BinDir;$env:Path"
  Write-Host "Added $BinDir to your user PATH."
}

$Ver = & $CmdWrapper --version
Write-Host ""
Write-Host "Installed dkg-verify $Ver successfully."
Write-Host "Try: dkg-verify --help"
Write-Host "Web demo: cd `"$RepoDir`" && pnpm dev:demo"
