# Cuts a grid picture (several small illustrations painted as one sheet) into separate files in art\.
# Usage:  powershell -File scripts\sliceart.ps1 -Source C:\path\sheet.jpg -Cols 3 -Rows 3 -Names hex_entrance,hex_cache,...
# Names run left to right, top to bottom; use "-" to skip a cell. -Inset trims the edges of each cell (the black lines
# between cells, and any slight unevenness in the grid).
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [int]$Cols = 3,
  [int]$Rows = 3,
  [Parameter(Mandatory = $true)][string[]]$Names,
  [double]$Inset = 0.06,
  [int]$Size = 384,
  [string]$Out = "",
  [switch]$Square
)
if (-not $Out) { $Out = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) "art" }
# -File passes a comma list as one string
if ($Names.Count -eq 1) { $Names = $Names[0] -split "," }
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile((Resolve-Path $Source))
$cw = $img.Width / $Cols
$ch = $img.Height / $Rows
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]90)
$i = 0
for ($r = 0; $r -lt $Rows; $r++) {
  for ($c = 0; $c -lt $Cols; $c++) {
    $name = if ($i -lt $Names.Count) { $Names[$i] } else { "-" }
    $i++
    if ($name -eq "-" -or -not $name) { continue }
    if ($Square) {
      # cells that are not square: take the square from the middle of each, so nothing is stretched
      $side = (1 - 2 * $Inset) * [Math]::Min($cw, $ch)
      $src = New-Object System.Drawing.RectangleF ((($c + 0.5) * $cw) - $side / 2), ((($r + 0.5) * $ch) - $side / 2), $side, $side
    } else {
      $src = New-Object System.Drawing.RectangleF (($c + $Inset) * $cw), (($r + $Inset) * $ch), ((1 - 2 * $Inset) * $cw), ((1 - 2 * $Inset) * $ch)
    }
    $bmp = New-Object System.Drawing.Bitmap $Size, $Size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($img, (New-Object System.Drawing.RectangleF 0, 0, $Size, $Size), $src, [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose()
    $path = Join-Path $Out "$name.jpg"
    $bmp.Save($path, $codec, $ep)
    $bmp.Dispose()
    Write-Output "$name.jpg"
  }
}
$img.Dispose()
