#!/bin/bash
# Build the Draft List OBS plugin for macOS and (optionally) install it for
# the current user.
#   ./build-mac.sh            build only
#   ./build-mac.sh install    build, then copy into ~/Library/Application Support/obs-studio/plugins
#   ./build-mac.sh pkg        build, then make release/DraftList-<version>.pkg
#   ./build-mac.sh release    signed + notarized pkg for sharing. Needs, in the login keychain:
#                               "Developer ID Application: ..." and "Developer ID Installer: ..." certificates,
#                               and a notarytool profile named "draftlist":
#                               xcrun notarytool store-credentials draftlist --apple-id <you@...> --team-id <TEAMID>
#                             Override names with SIGN_APP / SIGN_PKG / NOTARY_PROFILE env vars.
set -euo pipefail
cd "$(dirname "$0")"

cmake --preset macos >/dev/null                 # also re-copies the web UI into data/web
cmake --build --preset macos --config RelWithDebInfo

PLUGIN="build_macos/RelWithDebInfo/draftlist.plugin"
VERSION=$(python3 -c 'import json;print(json.load(open("buildspec.json"))["version"])')
echo "Built $PLUGIN ($VERSION)"

case "${1:-}" in
  install)
    DEST="$HOME/Library/Application Support/obs-studio/plugins"
    mkdir -p "$DEST"
    rm -rf "$DEST/draftlist.plugin"
    cp -R "$PLUGIN" "$DEST/"
    echo "Installed to $DEST/draftlist.plugin. Restart OBS to load it."
    ;;
  pkg|release)
    mkdir -p release/root
    rm -rf release/root/draftlist.plugin
    cp -R "$PLUGIN" release/root/
    PKG="release/DraftList-$VERSION.pkg"
    SIGN_ARGS=()
    if [ "$1" = release ]; then
      find_identity() { security find-identity -v ${2:-} | sed -n "s/.*\"\($1: .*\)\"/\1/p" | head -1; }
      SIGN_APP="${SIGN_APP:-$(find_identity "Developer ID Application" "-p codesigning")}"
      SIGN_PKG="${SIGN_PKG:-$(find_identity "Developer ID Installer")}"
      NOTARY_PROFILE="${NOTARY_PROFILE:-draftlist}"
      [ -n "$SIGN_APP" ] || { echo "No 'Developer ID Application' certificate in the keychain."; exit 1; }
      [ -n "$SIGN_PKG" ] || { echo "No 'Developer ID Installer' certificate in the keychain (Xcode > Settings > Accounts > Manage Certificates > + > Developer ID Installer)."; exit 1; }
      echo "Signing plugin as: $SIGN_APP"
      codesign --force --deep --options runtime --timestamp --sign "$SIGN_APP" release/root/draftlist.plugin
      codesign --verify --strict --verbose=2 release/root/draftlist.plugin
      SIGN_ARGS=(--sign "$SIGN_PKG" --timestamp)
      echo "Signing installer as: $SIGN_PKG"
    fi
    # OBS on Apple Silicon only loads plugins from the user's
    # ~/Library/Application Support/obs-studio/plugins, so the installer is a
    # per-user ("Install for me only") product: the component's path is applied
    # relative to the home folder. Bundle relocation is off so Installer never
    # moves it next to an older copy somewhere else.
    pkgbuild --analyze --root release/root release/component.plist >/dev/null
    plutil -replace 0.BundleIsRelocatable -bool NO release/component.plist
    pkgbuild --root release/root --component-plist release/component.plist \
      --install-location "/Library/Application Support/obs-studio/plugins" \
      --identifier xyz.vmedium.draftlist --version "$VERSION" \
      release/draftlist-component.pkg
    cat > release/distribution.xml <<DIST
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>Draft List for OBS $VERSION</title>
  <domains enable_anywhere="false" enable_currentUserHome="true" enable_localSystem="false"/>
  <options customize="never" require-scripts="false" hostArchitectures="arm64,x86_64"/>
  <choices-outline><line choice="draftlist"/></choices-outline>
  <choice id="draftlist" title="Draft List"><pkg-ref id="xyz.vmedium.draftlist"/></choice>
  <pkg-ref id="xyz.vmedium.draftlist" version="$VERSION" onConclusion="none">draftlist-component.pkg</pkg-ref>
</installer-gui-script>
DIST
    productbuild --distribution release/distribution.xml --package-path release \
      ${SIGN_ARGS[@]+"${SIGN_ARGS[@]}"} "$PKG"
    rm -f release/draftlist-component.pkg
    if [ "$1" = release ]; then
      echo "Notarizing (usually 1-5 minutes)..."
      xcrun notarytool submit "$PKG" --keychain-profile "$NOTARY_PROFILE" --wait
      xcrun stapler staple "$PKG"
      spctl --assess --type install --verbose=2 "$PKG"
    fi
    echo "Made $PKG"
    ;;
esac
