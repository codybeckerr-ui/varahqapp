#!/usr/bin/env bash
# Run ONLY from a separately checked out Ditto pilot branch.
# Does not touch PIOT, existing app folders, global Python, brew or launch agents.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root"
if [[ "$(uname -s)" != Darwin ]]; then
  printf '%s\n' 'This setup entry point is for macOS. Use the documented local test commands elsewhere.' >&2
  exit 1
fi
for command in python3 node npm; do
  command -v "$command" >/dev/null || { echo "Missing $command. Install a current compatible version before continuing."; exit 1; }
done
python3 -c 'import sys; assert sys.version_info >= (3,11), "Python 3.11+ required"'
node -e 'if (+process.versions.node.split(".")[0]<20) throw Error("Node 20+ required")'
venv="$root/artwork_studio/.pilot-venv"
marker="$root/artwork_studio/.__pilot_venv_marker"
if [[ -e "$venv" && ! -f "$marker" ]]; then echo 'An unrecognized environment already exists; refusing to modify it.' >&2; exit 1; fi
if [[ ! -d "$venv" ]]; then
  python3 -m venv "$venv"
  printf '%s\n' 'Ditto Artwork Studio pilot only' > "$marker"
fi
"$venv/bin/python" -m pip install --disable-pip-version-check --only-binary=:all: -r "$root/artwork_studio/requirements-mac-pilot.txt"
npm --prefix "$root/artwork_studio/cloud/testdb" ci --ignore-scripts --no-audit --no-fund
"$venv/bin/python" -m unittest discover -s tests -p 'test_artwork_studio*.py'
node --test tests/artwork_studio_dashboard.test.js
PATH="$venv/bin:$PATH" npm --prefix "$root/artwork_studio/cloud/testdb" test
echo 'Local pilot dependencies and synthetic tests passed. Starting the local test dashboard and Mac control center.'
"$venv/bin/python" -m artwork_studio.mac_launcher
