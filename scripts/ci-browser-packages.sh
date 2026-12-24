#!/usr/bin/env bash
# Installs the system packages Playwright needs on a GitHub runner, reusing the .deb files kept
# between runs. Usage: ci-browser-packages.sh <folder with .deb files> <exact cache hit: true|false>
set -euo pipefail

debs=${1:?folder with .deb files}
exact=${2:-false}
mkdir -p "$debs"

# Same runner image and same Playwright version: every package is here, so nothing is downloaded.
if [ "$exact" = true ] && compgen -G "$debs/*.deb" >/dev/null; then
  if sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    --no-download "$debs"/*.deb; then
    exit 0
  fi
  echo '::warning::The kept packages no longer fit this runner; downloading them again.'
fi

# Otherwise Playwright installs them as usual. apt reads and keeps the packages in the same folder,
# so it downloads only what is missing, and retries a connection that stalls.
sudo mkdir -p "$debs/partial"
sudo tee /etc/apt/apt.conf.d/99-kept-packages >/dev/null <<CONF
Dir::Cache::archives "$debs/";
APT::Keep-Downloaded-Packages "true";
Acquire::Retries "5";
Acquire::http::Timeout "30";
Acquire::https::Timeout "30";
CONF
pnpm -F @terafolio/e2e exec playwright install-deps chromium webkit

sudo rm -rf "$debs/partial" "$debs/lock"
sudo chown -R "$(id -u):$(id -g)" "$debs"
# Packages from an older runner image must not reach the next exact hit.
for deb in "$debs"/*.deb; do
  [ -e "$deb" ] || continue
  name=$(dpkg-deb -f "$deb" Package)
  kept=$(dpkg-deb -f "$deb" Version)
  installed=$(dpkg-query -W -f='${Version}' "$name" 2>/dev/null || true)
  [ "$kept" = "$installed" ] || rm -f "$deb"
done
