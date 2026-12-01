#!/bin/bash
# One-time setup for building Lulu on macOS (Apple Silicon). Safe to re-run.
set -e
cd "$(dirname "$0")"
echo "== Lulu setup =="

if ! xcode-select -p >/dev/null 2>&1; then
  echo "Xcode Command Line Tools are missing. A system dialog will open: click Install,"
  echo "wait for it to finish, then run this script again."
  xcode-select --install || true
  exit 1
fi
echo "Xcode CLT: ok"

if ! command -v cargo >/dev/null 2>&1 && [ ! -f "$HOME/.cargo/env" ]; then
  echo "Installing Rust (rustup, minimal profile)..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
fi
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh"
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install it from https://nodejs.org (LTS) or 'brew install node', then re-run."
  exit 1
fi

echo "rustc: $(rustc --version)"; echo "cargo: $(cargo --version)"; echo "node:  $(node --version)"
npm install
if [ ! -f src-tauri/icons/icon.icns ]; then
  [ -f src-tauri/icons/icon.png ] || node tools/make-icon.mjs
  npx tauri icon src-tauri/icons/icon.png
fi
echo
echo "Setup done. Quick check:  npm test"
echo "Run Lulu on your desktop: npm run tauri dev   (first build takes several minutes)"
