#!/usr/bin/env sh
set -eu

REPO_URL="https://github.com/OpenDKG/evidence-kit-and-universal-verifier.git"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
INSTALL_ROOT="$DATA_HOME/dkg-verify"
REPO_DIR="$INSTALL_ROOT/repo"
BIN_DIR="${HOME}/.local/bin"

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Error: $1 is required. $2" >&2
    exit 1
  fi
}

need_cmd git "Install Git and retry."
need_cmd node "Install Node.js 22+ from https://nodejs.org/ and retry."

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Error: Node.js 22 or newer is required (found v$NODE_MAJOR)." >&2
  exit 1
fi

mkdir -p "$INSTALL_ROOT" "$BIN_DIR"

if [ -d "$REPO_DIR/.git" ]; then
  echo "Updating Evidence Kit & Universal Verifier in $REPO_DIR..."
  git -C "$REPO_DIR" fetch --depth 1 origin main
  git -C "$REPO_DIR" reset --hard origin/main
else
  echo "Cloning Evidence Kit & Universal Verifier into $REPO_DIR..."
  git clone --depth 1 "$REPO_URL" "$REPO_DIR"
fi

cd "$REPO_DIR"
if command -v pnpm >/dev/null 2>&1; then
  pnpm install --frozen-lockfile
  pnpm build
elif command -v corepack >/dev/null 2>&1; then
  corepack pnpm install --frozen-lockfile
  corepack pnpm build
else
  npx -y pnpm@11 install --frozen-lockfile
  npx -y pnpm@11 build
fi

CLI_ENTRY="$REPO_DIR/packages/cli/dist/index.js"
BIN_TARGET="$BIN_DIR/dkg-verify"
cat > "$BIN_TARGET" <<EOF
#!/usr/bin/env sh
exec node "$CLI_ENTRY" "\$@"
EOF
chmod +x "$BIN_TARGET"

VERSION="$("$BIN_TARGET" --version)"
echo ""
echo "Installed dkg-verify $VERSION to $BIN_TARGET."
case ":${PATH}:" in
  *":$BIN_DIR:"*) ;;
  *)
    echo "Note: add $BIN_DIR to your PATH (e.g. export PATH=\"\$HOME/.local/bin:\$PATH\")."
    ;;
esac
echo "Try: dkg-verify --help"
echo "Web demo: cd \"$REPO_DIR\" && pnpm dev:demo"
