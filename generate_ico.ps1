Add-Type -AssemblyName System.Drawing

$srcPath = "C:\BOT\gst billing software\src\assets\logo.jpg"
$destPath = "C:\BOT\gst billing software\electron\icon.ico"

# Load source image
$srcImg = [System.Drawing.Bitmap]::FromFile($srcPath)

# Create 256x256 target image
$canvas = New-Object System.Drawing.Bitmap(256, 256)
$graphics = [System.Drawing.Graphics]::FromImage($canvas)

# Set high-quality scaling settings
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

# Draw resized image
$graphics.DrawImage($srcImg, 0, 0, 256, 256)

# Save to memory stream as PNG
$ms = New-Object System.IO.MemoryStream
$canvas.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $ms.ToArray()

# Close streams and graphics
$graphics.Dispose()
$canvas.Dispose()
$srcImg.Dispose()
$ms.Dispose()

# Build ICO file bytes
$pngSize = $pngBytes.Length

$icoHeader = [byte[]]@(
    0x00, 0x00, # Reserved
    0x01, 0x00, # Type (1 = Icon)
    0x01, 0x00  # Image count (1)
)

$icoEntry = [byte[]]@(
    0x00,       # Width (00 means 256)
    0x00,       # Height (00 means 256)
    0x00,       # Palette colors (0)
    0x00,       # Reserved
    0x01, 0x00, # Color planes (1)
    0x20, 0x00  # Bits per pixel (32)
)

# Convert png size to 4-byte little-endian array
$sizeBytes = [System.BitConverter]::GetBytes($pngSize)
# Offset of PNG data is 6 (header) + 16 (entry) = 22
$offsetBytes = [System.BitConverter]::GetBytes(22)

# Combine everything
$icoBytes = New-Object byte[] (6 + 16 + $pngSize)
[System.Buffer]::BlockCopy($icoHeader, 0, $icoBytes, 0, 6)
[System.Buffer]::BlockCopy($icoEntry, 0, $icoBytes, 6, 6)
[System.Buffer]::BlockCopy($sizeBytes, 0, $icoBytes, 12, 4)
[System.Buffer]::BlockCopy($offsetBytes, 0, $icoBytes, 16, 4)
[System.Buffer]::BlockCopy($pngBytes, 0, $icoBytes, 22, $pngSize)

# Write to file
[System.IO.File]::WriteAllBytes($destPath, $icoBytes)
Write-Host "Successfully generated valid 256x256 ICO file at $destPath of size $($icoBytes.Length) bytes."
