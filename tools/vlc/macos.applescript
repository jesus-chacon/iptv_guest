use framework "Foundation"
use scripting additions

on open location launchUrl
  set catalogOrigin to current application's NSBundle's mainBundle()'s objectForInfoDictionaryKey:"IPTVGuestCatalogOrigin"
  if catalogOrigin is missing value then return

  set schemePrefix to "iptv-guest-vlc://play/"
  set mediaPrefix to schemePrefix & (catalogOrigin as text) & "/api/downloads/"
  set link to current application's NSString's stringWithString:launchUrl
  if not (link's hasPrefix:mediaPrefix) then return

  set mediaPath to link's substringFromIndex:(length of mediaPrefix)
  set filePattern to "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/file"
  set validFile to current application's NSPredicate's predicateWithFormat:"SELF MATCHES %@" argumentArray:{filePattern}
  if not (validFile's evaluateWithObject:mediaPath) then return

  set mediaUrl to (link's substringFromIndex:(length of schemePrefix)) as text
  try
    do shell script "/usr/bin/open -n -b org.videolan.vlc --args " & quoted form of mediaUrl
  on error
    display dialog "No se pudo abrir VLC. Comprueba que esté instalado." buttons {"OK"} default button 1
  end try
end open location
