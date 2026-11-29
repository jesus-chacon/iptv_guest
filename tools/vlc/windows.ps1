$ErrorActionPreference = "Stop"

if ($args[0] -ceq "play") {
  if ($args.Count -ne 4) { exit 1 }

  $catalogOrigin = $args[1]
  $vlcPath = $args[2]
  $launchUrl = $args[3]
  $schemePrefix = "iptv-guest-vlc://play/"
  $mediaPrefix = [regex]::Escape("$schemePrefix$catalogOrigin/api/downloads/")

  if ($launchUrl -cnotmatch ('\A' + $mediaPrefix + '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/file\z')) {
    exit 1
  }

  $mediaUrl = $launchUrl.Substring($schemePrefix.Length)
  Start-Process -FilePath $vlcPath -ArgumentList $mediaUrl
  return
}

$catalogUrl = $null
if ($args.Count -lt 2 -or $args.Count -gt 3 -or $args[0] -cne "install" -or
    -not [Uri]::TryCreate($args[1], [UriKind]::Absolute, [ref]$catalogUrl) -or
    $catalogUrl.Scheme -notin @("http", "https") -or -not $catalogUrl.Host -or
    $catalogUrl.AbsolutePath -ne "/" -or $catalogUrl.UserInfo -or $catalogUrl.Query -or $catalogUrl.Fragment) {
  throw "Usage: windows.ps1 install https://iptv.example [path to vlc.exe]"
}

$catalogOrigin = $catalogUrl.GetComponents([UriComponents]::SchemeAndServer, [UriFormat]::UriEscaped)
$vlcPath = $args[2]

if (-not $vlcPath) {
  $vlcPath = @($env:ProgramFiles, ${env:ProgramFiles(x86)}) |
    Where-Object { $_ } |
    ForEach-Object { Join-Path $_ "VideoLAN\VLC\vlc.exe" } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
    Select-Object -First 1
}

if (-not $vlcPath -or -not (Test-Path -LiteralPath $vlcPath -PathType Leaf)) {
  throw "VLC executable not found. Pass the path to vlc.exe as the last argument."
}

$vlcPath = (Get-Item -LiteralPath $vlcPath).FullName
$launcherDir = Join-Path $env:LOCALAPPDATA "IPTV Guest VLC"
$launcherPath = Join-Path $launcherDir "windows.ps1"
$null = New-Item -ItemType Directory -Force -Path $launcherDir

if ($PSCommandPath -ne $launcherPath) {
  Copy-Item -LiteralPath $PSCommandPath -Destination $launcherPath -Force
}

$powerShellPath = Join-Path $PSHOME "powershell.exe"
$command = '"{0}" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{1}" play "{2}" "{3}" "%1"' -f $powerShellPath, $launcherPath, $catalogOrigin, $vlcPath
$protocol = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\Classes\iptv-guest-vlc")
$protocol.SetValue("", "URL:IPTV Guest VLC")
$protocol.SetValue("URL Protocol", "")
$handler = $protocol.CreateSubKey("shell\open\command")
$handler.SetValue("", $command)
$handler.Dispose()
$protocol.Dispose()

Write-Output "VLC launcher configured for $catalogOrigin"
