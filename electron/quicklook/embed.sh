#!/bin/bash
# Embed the Quick Look app extension into a freshly packaged macOS Signal app.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="${1:?Usage: bash quicklook/embed.sh /path/to/Signal\ Live\ Sync.app}"
[[ -f "$APP/Contents/Info.plist" ]] || { echo "Missing host app" >&2; exit 1; }
# The native packager's unsigned bundle may retain linker-only signatures.
# Seal the existing Electron helpers before embedding the sandboxed extension.
codesign --force --deep --sign - "$APP"
EXT="$APP/Contents/PlugIns/SignalMIDIPreview.appex"
mkdir -p "$EXT/Contents/MacOS"
cp "$DIR/Info.plist" "$EXT/Contents/Info.plist"
for key in CFBundleVersion CFBundleShortVersionString; do
  value=$(/usr/libexec/PlistBuddy -c "Print :$key" "$APP/Contents/Info.plist")
  /usr/libexec/PlistBuddy -c "Set :$key $value" "$EXT/Contents/Info.plist"
done
xcrun clang -fobjc-arc -fblocks -fapplication-extension -mmacosx-version-min=13.0 \
  -arch arm64 -framework Cocoa -framework QuickLookUI -framework AVFAudio \
  -Wl,-e,_NSExtensionMain "$DIR/MIDIPreviewController.m" -o "$EXT/Contents/MacOS/SignalMIDIPreview"
codesign --force --sign - --entitlements "$DIR/entitlements.plist" "$EXT"
# Do not deep-sign, which would replace the extension's sandbox entitlement.
codesign --force --sign - "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
