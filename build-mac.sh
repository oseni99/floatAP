#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"
version=45.6.1
architecture="$(uname -m)"
if [[ "$architecture" == x86_64 ]]; then architecture=x64; fi
archive="electron-v${version}-darwin-${architecture}.zip"
release="https://github.com/electron/electron/releases/download/v${version}"
cache="work/build-electron-${version}-${architecture}"
app="work/Floating Chat.app"
mkdir -p "$cache" outputs

if [[ ! -d "$cache/Electron.app" ]]; then
  curl -fsSL --retry 2 "$release/$archive" -o "$cache/$archive"
  curl -fsSL --retry 2 "$release/SHASUMS256.txt" -o "$cache/SHASUMS256.txt"
  (
    cd "$cache"
    awk -v file="$archive" '$2 == "*" file {print}' SHASUMS256.txt | shasum -a 256 -c -
  )
  ditto -x -k "$cache/$archive" "$cache"
fi

# Stage a fresh bundle so a rebuild cannot leave an old source file inside it.
stage="$(mktemp -d "$PWD/work/package.XXXXXX")"
backup="$stage/previous.app"
cleanup() {
  if [[ (-e "$backup" || -L "$backup") && ! -e "$app" && ! -L "$app" ]]; then
    if ! mv "$backup" "$app"; then
      printf 'Could not restore the previous app. It remains at %s\n' "$backup" >&2
      return 1
    fi
  fi
  rm -rf "$stage"
}
trap cleanup EXIT
bundle="$stage/Floating Chat.app"
ditto "$cache/Electron.app" "$bundle"
info="$bundle/Contents/Info.plist"
plutil -replace CFBundleName -string 'Floating Chat' "$info"
plutil -replace CFBundleDisplayName -string 'Floating Chat' "$info"
plutil -replace CFBundleIdentifier -string 'local.floatingchat.mac' "$info"
plutil -insert LSUIElement -bool YES "$info"
plutil -replace CFBundleShortVersionString -string '1.0.0' "$info"
plutil -replace CFBundleVersion -string '1.0.0' "$info"
mkdir -p "$bundle/Contents/Resources/app"
ditto src "$bundle/Contents/Resources/app"
codesign --force --deep --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
ditto -c -k --keepParent "$bundle" "$stage/Floating Chat for Mac.zip"
if [[ -e "$app" || -L "$app" ]]; then
  mv "$app" "$backup"
fi
mv "$bundle" "$app"
mv -f "$stage/Floating Chat for Mac.zip" "outputs/Floating Chat for Mac.zip"
