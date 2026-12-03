# Virband setup for a Windows PC: installs what the game needs, gets the game, and puts shortcuts on the desktop.
#
# On a PC that has nothing yet, paste this into PowerShell:
#   irm https://raw.githubusercontent.com/tellesus/virband/main/install.ps1 | iex
# Or download the ZIP from GitHub, unpack it, and double-click install.bat inside it.
#
# Safe to run again: it skips whatever is already there, and it also brings an existing copy up to date.
param(
  [string]$Dir = (Join-Path $env:USERPROFILE "Virband"),
  [string]$Repo = "https://github.com/tellesus/virband.git",
  [switch]$NoTunnel,   # skip cloudflared (only needed to let friends outside your network join)
  [switch]$NoShortcuts
)
$ErrorActionPreference = "Stop"
function Say($t) { Write-Host "`n== $t" -ForegroundColor Yellow }
function Update-PathFromSystem {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Test-Command($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }
function Install-WithWinget($id, $label) {
  if (-not (Test-Command winget)) {
    throw "$label is missing and winget is not available on this PC. Install $label by hand, then run this again."
  }
  Write-Host "Installing $label (Windows may ask for permission)..."
  winget install --id $id -e --silent --accept-source-agreements --accept-package-agreements | Out-Host
  Update-PathFromSystem
}

# When run from inside an unpacked copy (install.bat), set that copy up rather than a new one.
if (-not $PSBoundParameters.ContainsKey("Dir") -and $PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "package.json"))) { $Dir = $PSScriptRoot }

Say "Checking for Node.js"
Update-PathFromSystem
if (-not (Test-Command node)) { Install-WithWinget "OpenJS.NodeJS.LTS" "Node.js" }
if (-not (Test-Command node)) { throw "Node.js still isn't found. Close this window, open a new one, and run the setup again." }
Write-Host "Node.js $(node --version)"

Say "Checking for Git (used to fetch updates)"
if (-not (Test-Command git)) { Install-WithWinget "Git.Git" "Git" }
$haveGit = Test-Command git

if (-not $NoTunnel) {
  Say "Checking for cloudflared (lets friends outside your network join)"
  if (-not (Test-Command cloudflared)) {
    try { Install-WithWinget "Cloudflare.cloudflared" "cloudflared" } catch { Write-Warning "cloudflared wasn't installed: $_. tunnel.bat will remind you later." }
  }
}

Say "Getting the game into $Dir"
if (Test-Path (Join-Path $Dir ".git")) {
  if ($haveGit) {
    Push-Location $Dir
    try {
      $changes = git status --porcelain --untracked-files=no
      if ($changes) { Write-Warning "This copy has local edits, so it was not updated. (Use update.bat once they are committed or put aside.)" }
      else { git pull --ff-only | Out-Host }
    } finally { Pop-Location }
  }
} elseif (Test-Path (Join-Path $Dir "package.json")) {
  # An unpacked ZIP: link it to GitHub so update.bat works from now on. The files stay exactly as they are.
  if ($haveGit) {
    Push-Location $Dir
    try {
      git init -q -b main
      git remote add origin $Repo
      git fetch -q origin main
      git reset -q origin/main
      git branch -q --set-upstream-to=origin/main main
      Write-Host "Linked this copy to $Repo for updates."
    } catch { Write-Warning "Could not link this copy to GitHub ($_). The game still works; updates mean downloading the ZIP again." }
    finally { Pop-Location }
  }
} else {
  if (-not $haveGit) { throw "Git is needed to download the game. Install Git, or download the ZIP from GitHub and run install.bat inside it." }
  if ((Test-Path $Dir) -and (Get-ChildItem $Dir -Force | Select-Object -First 1)) { throw "$Dir already exists and isn't a Virband copy. Pick another place with -Dir." }
  git clone $Repo $Dir | Out-Host
}

Say "Installing the game's packages"
Push-Location $Dir
try {
  # (npm ci installs exactly what package-lock.json lists and never rewrites it, so update.bat's git pull stays clean)
  npm ci --no-audit --no-fund | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "Installing the packages failed (see above)." }
  npm run build | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "The build failed (see above)." }
} finally { Pop-Location }

if (-not $NoShortcuts) {
  Say "Putting shortcuts on the desktop"
  $desktop = [Environment]::GetFolderPath("Desktop")
  $shell = New-Object -ComObject WScript.Shell
  foreach ($s in @(
      @{ Name = "Virband"; Target = "start.bat"; Icon = "art\virband.ico"; Note = "Start the Virband game server and open the DM page" },
      @{ Name = "Virband tunnel"; Target = "tunnel.bat"; Icon = "art\tunnel.ico"; Note = "Give friends outside your network a link to the running game" })) {
    $lnk = $shell.CreateShortcut((Join-Path $desktop "$($s.Name).lnk"))
    $lnk.TargetPath = Join-Path $Dir $s.Target
    $lnk.WorkingDirectory = $Dir
    $lnk.Description = $s.Note
    $icon = Join-Path $Dir $s.Icon
    if (Test-Path $icon) { $lnk.IconLocation = $icon }
    $lnk.Save()
    Write-Host "  $($s.Name)"
  }
}

Say "Done"
Write-Host "Double-click 'Virband' on the desktop to start the game. It opens the DM page in your browser."
Write-Host "Friends on your Wi-Fi use the LAN link it prints (allow Node.js through the firewall when Windows asks)."
Write-Host "Friends elsewhere: also double-click 'Virband tunnel' and send them the trycloudflare.com link."
