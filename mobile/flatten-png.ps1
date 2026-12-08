# Re-saves PNGs as 24-bit RGB (no alpha channel). The App Store rejects an app icon that has one.
# Usage: powershell -File flatten-png.ps1 file1.png file2.png ...
Add-Type -AssemblyName System.Drawing
foreach ($f in $args) {
  $full = (Resolve-Path $f).Path
  $src = [System.Drawing.Image]::FromFile($full)
  $bmp = New-Object System.Drawing.Bitmap($src.Width, $src.Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::White)
  $g.DrawImage($src, 0, 0, $src.Width, $src.Height)
  $g.Dispose(); $src.Dispose()
  $bmp.Save($full, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Output "flattened $f"
}
