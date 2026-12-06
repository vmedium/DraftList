#!/bin/bash
# Build the Draft List OBS plugin for macOS and (optionally) install it for
# the current user.
#   ./build-mac.sh            build only
#   ./build-mac.sh install    build, then copy into ~/Library/Application Support/obs-studio/plugins
#   ./build-mac.sh pkg        build, then make release/DraftList-<version>.pkg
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
  pkg)
    mkdir -p release/root
    rm -rf release/root/draftlist.plugin
    cp -R "$PLUGIN" release/root/
    pkgbuild --root release/root \
      --install-location "/Library/Application Support/obs-studio/plugins" \
      --identifier xyz.vmedium.draftlist --version "$VERSION" \
      "release/DraftList-$VERSION.pkg"
    echo "Made release/DraftList-$VERSION.pkg"
    ;;
esac
