#!/bin/bash
# Baut Coda.app als Universal-Binary (Apple Silicon + Intel) und packt sie als ZIP für ein GitHub-Release.
#
#   ./scripts/release-macos.sh                 bauen, signieren, packen
#   ./scripts/release-macos.sh --app Coda.app  nur signieren und packen (z. B. auf dem Mac des Zertifikatsinhabers)
#
# Signatur:
# - Liegt ein Zertifikat „Developer ID Application“ im Schlüsselbund, wird damit signiert und bei Apple notarisiert. Dafür
#   muss einmalig ein notarytool-Profil gespeichert sein (Name „coda“ oder CODA_NOTARY_PROFILE) (`xcrun notarytool store-credentials`).
# - Sonst ad hoc: Das ZIP funktioniert, aber macOS blockiert den ersten Start.
#
# Bewusst OHNE src-tauri/Entitlements.plist: Diese Rechte schalten die App Sandbox ein (für den Mac App Store). Mit Sandbox
# liegt die Bibliothek unter ~/Library/Containers, vorhandene Bibliotheken wären nach dem Update leer.
set -euo pipefail
start_dir=$PWD
cd "$(dirname "$0")/.."

fail() {
  echo "Fehler: $*" >&2
  exit 1
}

target=universal-apple-darwin
out="release"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

source_app=""
if [[ "${1:-}" == "--app" ]]; then
  source_app="${2:-}"
  # Relative Pfade gelten ab dem Ordner, in dem das Skript aufgerufen wurde.
  [[ "$source_app" == /* ]] || source_app="$start_dir/$source_app"
  [[ -d "$source_app" ]] || fail "App nicht gefunden: $source_app"
elif [[ $# -gt 0 ]]; then
  fail "Unbekannte Option: $1"
fi

# Vor dem langen Build prüfen, ob die Notarisierung überhaupt möglich ist.
identity="${CODA_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p' | head -1)}"
profile="${CODA_NOTARY_PROFILE:-coda}"
if [[ -n "$identity" ]]; then
  xcrun notarytool history --keychain-profile "$profile" >/dev/null 2>&1 ||
    fail "notarytool-Profil „${profile}“ fehlt oder ist ungültig. Anlegen: xcrun notarytool store-credentials ${profile}"
fi

if [[ -z "$source_app" ]]; then
  # Rust schreibt Quellpfade (für Panic-Meldungen) ins Binary; ohne Ersetzung stünde dort der Benutzername dieses Rechners.
  export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME=/build"
  # Veröffentlichte Versionen enthalten keine Client-IDs für Spotify und Tidal: Jeder Nutzer trägt die seiner eigenen App ein.
  # Der leere Wert hat Vorrang vor .env.
  export VITE_SPOTIFY_CLIENT_ID="" VITE_TIDAL_CLIENT_ID=""
  npm run tauri build -- --target "$target" --bundles app
  # Geprüft wird dist/, weil Tauri die Dateien im Binary komprimiert.
  ids=$(cat .env .env.* 2>/dev/null | sed -nE 's/^[[:space:]]*VITE_(SPOTIFY|TIDAL)_CLIENT_ID[[:space:]]*=[^A-Za-z0-9_-]*([A-Za-z0-9_-]{8,64}).*/\2/p' || true)
  for id in $ids; do
    ! grep -rqF -- "$id" dist || fail "Die Oberfläche enthält eine Client-ID aus .env."
  done
  source_app="src-tauri/target/$target/release/bundle/macos/Coda.app"
fi

app="$work/Coda.app"
ditto "$source_app" "$app"
xattr -cr "$app"

version=$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")
archs=$(lipo -archs "$app/Contents/MacOS/coda")
[[ "$archs" == *arm64* && "$archs" == *x86_64* ]] || fail "Kein Universal-Binary ($archs)."
! grep -rqaF "$HOME" "$app" || fail "Das Bundle enthält Pfade aus $HOME."

if [[ -n "$identity" ]]; then
  echo "Signiere mit: $identity"
  codesign --force --options runtime --timestamp --sign "$identity" "$app"
else
  echo "Kein Developer-ID-Zertifikat gefunden: ad hoc signiert, nicht notarisiert."
  codesign --force --options runtime --sign - "$app"
fi
codesign --verify --deep --strict "$app"
! codesign -d --entitlements - "$app" 2>/dev/null | grep -q app-sandbox || fail "Das Bundle ist mit App Sandbox signiert."

if [[ -n "$identity" ]]; then
  ditto -c -k --sequesterRsrc --keepParent "$app" "$work/upload.zip"
  xcrun notarytool submit "$work/upload.zip" --keychain-profile "$profile" --wait | tee "$work/notary.log"
  grep -q "status: Accepted" "$work/notary.log" ||
    fail "Notarisierung abgelehnt. Details: xcrun notarytool log <id> --keychain-profile $profile"
  # Das Ticket an die App heften, damit der erste Start auch ohne Internet klappt.
  xcrun stapler staple "$app"
fi

mkdir -p "$out"
zip="$out/Coda-$version-macos-universal.zip"
rm -f "$zip" "$zip.sha256"
# ditto erhält Rechte und Signatur des Bundles (zip -r kann sie beschädigen).
ditto -c -k --sequesterRsrc --keepParent "$app" "$zip"
(cd "$out" && shasum -a 256 "$(basename "$zip")" > "$(basename "$zip").sha256")

# Geprüft wird, was Nutzer bekommen: die App aus dem fertigen ZIP.
mkdir "$work/check"
ditto -x -k "$zip" "$work/check"
codesign --verify --deep --strict "$work/check/Coda.app"
if [[ -n "$identity" ]]; then
  xcrun stapler validate "$work/check/Coda.app"
  spctl --assess --type execute --verbose=2 "$work/check/Coda.app"
fi
echo "Fertig: $zip"
