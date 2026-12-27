# Opens the DM page of the game on this PC in the default browser, once the server answers.
# start.bat (and so the desktop shortcut) runs this. The DM token is read from saves\dm-token.txt at the moment
# of opening, so it never sits in the shortcut or in any tracked file. playtest.bat passes its own port and saves folder.
param([int]$Port = 3000, [int]$WaitSeconds = 120, [string]$Saves = "saves")
$root = Split-Path -Parent $PSScriptRoot
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$up = $false
while ((Get-Date) -lt $deadline) {
  try { $c = New-Object Net.Sockets.TcpClient('127.0.0.1', $Port); $c.Close(); $up = $true; break } catch { Start-Sleep -Milliseconds 500 }
}
if (-not $up) { exit 1 }
$tokenFile = Join-Path (Join-Path $root $Saves) 'dm-token.txt'
$url = "http://localhost:$Port/"
for ($i = 0; $i -lt 20 -and -not (Test-Path $tokenFile); $i++) { Start-Sleep -Milliseconds 250 }
if (Test-Path $tokenFile) {
  $t = (Get-Content $tokenFile -Raw).Trim()
  if ($t -match '^[0-9a-f]{8}$') { $url += "?dm=$t" }
}
Start-Process $url
