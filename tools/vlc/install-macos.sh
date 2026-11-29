#!/bin/bash
set -euo pipefail

catalogOrigin=${1:-}
catalogOrigin=${catalogOrigin%/}
originPattern='^https?://([a-z0-9.-]+|\[[0-9a-f:]+\])(:[0-9]+)?$'

if [[ $# != 1 || ! $catalogOrigin =~ $originPattern ]]; then
  printf '%s\n' 'Uso: bash tools/vlc/install-macos.sh https://iptv.example' >&2
  exit 1
fi

applicationsDir="$HOME/Applications"
appPath="$applicationsDir/IPTV Guest VLC.app"
scriptDir=$(dirname "$0")
plistPath="$appPath/Contents/Info.plist"

mkdir -p "$applicationsDir"
/usr/bin/osacompile -o "$appPath" "$scriptDir/macos.applescript"
/usr/bin/plutil -replace CFBundleIdentifier -string 'local.iptvguest.vlc' "$plistPath"
/usr/bin/plutil -replace CFBundleURLTypes -json \
  '[{"CFBundleTypeRole":"Viewer","CFBundleURLName":"local.iptvguest.vlc","CFBundleURLSchemes":["iptv-guest-vlc"]}]' \
  "$plistPath"
/usr/bin/plutil -replace IPTVGuestCatalogOrigin -string "$catalogOrigin" "$plistPath"
/usr/bin/plutil -replace LSUIElement -bool true "$plistPath"
/usr/bin/codesign --force --sign - "$appPath"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$appPath"

printf 'Lanzador de VLC configurado para %s\n' "$catalogOrigin"
