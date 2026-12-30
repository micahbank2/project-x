#!/bin/bash
# Sets up Project X on an always-on Linux computer, for the user who runs it.
#
#   ./scripts/project-x-server.sh            build this checkout, start it, and keep it running
#   ./scripts/project-x-server.sh pair       print a one-time address to open it from your own computer
#   ./scripts/project-x-server.sh status     say whether it runs, and who can reach it
#   ./scripts/project-x-server.sh run        run it in this window, to see what goes wrong
#   ./scripts/project-x-server.sh remove     stop it and remove the service; your data stays
#
# Private by default: it answers only on this computer (127.0.0.1). It opens nothing to the
# internet, needs no admin password, and holds no secret. See docs/project-x-server.md.
set -euo pipefail

# Official checksums from https://nodejs.org/dist/v26.14.0/SHASUMS256.txt
NODE_VERSION="26.14.0"
NODE_SHA_X64="a7fa9204c3f21869de0e3e6658ad8fbd119ade99de373d5791c3b72a7f34341c"
NODE_SHA_ARM64="206121672327663b8b41d73a3a72bd412f4e5d336aad55cbdb3abe4af06787c7"

SOURCE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
TOOLS="$HOME/.project-x-build"
DATA="$HOME/.project-x"
HOST="127.0.0.1"
PORT="${PROJECT_X_PORT:-47830}"
UNIT="project-x.service"
UNIT_FILE="$HOME/.config/systemd/user/$UNIT"
# The build's highest use was 5.8 GB, so it needs this much memory and swap together.
NEED_MB=6500
NEED_DISK_GB=10

say() { printf '%s\n' "$*"; }
stop() {
  printf '\n%s\n' "$*" >&2
  exit 1
}

node_home() { printf '%s' "$TOOLS/node-v$NODE_VERSION"; }

tool() {
  env PATH="$(node_home)/bin:$TOOLS/pnpm/node_modules/.bin:$SOURCE/node_modules/.bin:$PATH" \
    DO_NOT_TRACK=1 "$@"
}

project_x() { tool node "$SOURCE/apps/server/dist/bin.mjs" "$@"; }

check_computer() {
  local memory disk name missing=""
  [ "$(uname -s)" = "Linux" ] || stop "This script is for Linux. On a Mac, use scripts/install-project-x.sh."
  [ "$(id -u)" != "0" ] || stop "Run this as a normal user, not as root. The AI gets the rights of this user."
  [[ $PORT =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] ||
    stop "PROJECT_X_PORT must be a number from 1024 to 65535."
  case "$(uname -m)" in
    x86_64) ARCH="x64" NODE_SHA=$NODE_SHA_X64 ;;
    aarch64 | arm64) ARCH="arm64" NODE_SHA=$NODE_SHA_ARM64 ;;
    *) stop "This computer has a $(uname -m) chip. Project X needs x86_64 or arm64." ;;
  esac
  for name in git curl tar sha256sum python3 make c++ systemctl; do
    command -v "$name" >/dev/null 2>&1 || missing="$missing $name"
  done
  [ -z "$missing" ] || stop "These programs are missing:$missing
On Ubuntu or Debian an admin can add them with:
  sudo apt install git curl tar python3 build-essential"

  memory=$(awk '/^(MemTotal|SwapTotal):/ { total += $2 } END { print int(total / 1024) }' /proc/meminfo)
  if [ "$memory" -lt "$NEED_MB" ]; then
    stop "This computer has $memory MB of memory and swap. The build needs $NEED_MB MB; running it needs far less.
An admin can add 4 GB of swap, which is disk space used as slow memory:
  sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
Then run this script again."
  fi
  disk=$(($(df -Pk "$HOME" | awk 'NR == 2 { print $4 }') / 1024 / 1024))
  [ "$disk" -ge "$NEED_DISK_GB" ] || stop "This computer has $disk GB of free disk space. It needs $NEED_DISK_GB GB."
  say "This computer is ready: $ARCH chip, $memory MB of memory and swap, $disk GB free."
}

get_tools() {
  local home archive pnpm wanted
  home=$(node_home)
  mkdir -p "$TOOLS"
  if [ ! -x "$home/bin/node" ]; then
    say "Getting Node $NODE_VERSION."
    archive="$TOOLS/node.tar.gz"
    curl --fail --silent --show-error --location --proto '=https' --retry 3 --output "$archive" \
      "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$ARCH.tar.gz" ||
      stop "Could not download Node. Check the internet connection."
    if [ "$(sha256sum "$archive" | awk '{ print $1 }')" != "$NODE_SHA" ]; then
      rm -f "$archive"
      stop "The Node download is not the file it should be, so it was thrown away."
    fi
    rm -rf "$home.part"
    mkdir "$home.part"
    tar -xzf "$archive" -C "$home.part" --strip-components 1
    rm -f "$archive"
    mv "$home.part" "$home"
  fi
  wanted=$(tool node -p 'require(process.argv[1]).engines.node' "$SOURCE/package.json")
  [ "$wanted" = "$NODE_VERSION" ] || stop "This code needs Node $wanted, but this script brings Node $NODE_VERSION. Update the script first."
  pnpm=$(tool node -p 'require(process.argv[1]).packageManager.split("+")[0]' "$SOURCE/package.json")
  if [ "$(cat "$TOOLS/pnpm/version" 2>/dev/null || true)" != "$pnpm" ]; then
    rm -rf "$TOOLS/pnpm"
    mkdir -p "$TOOLS/pnpm"
    tool npm install --prefix "$TOOLS/pnpm" --no-audit --no-fund --loglevel error "$pnpm"
    printf '%s\n' "$pnpm" >"$TOOLS/pnpm/version"
  fi
}

build() {
  local version
  cd "$SOURCE"
  say "Getting the parts it is made of."
  tool pnpm install --frozen-lockfile --reporter=append-only --filter @t3tools/monorepo \
    --filter '@t3tools/scripts...' --filter 't3...' --filter '@t3tools/web...' >"$TOOLS/install.log" 2>&1 ||
    stop "This step failed. Read $TOOLS/install.log"
  say "Building. This takes a few minutes, longer with little memory."
  version=$(tool node -p 'require(process.argv[1]).version.split("-")[0]' "$SOURCE/apps/server/package.json")
  tool env APP_VERSION="$version-projectx.1" T3CODE_WEB_SOURCEMAP=0 \
    vp run --filter @t3tools/web --filter t3 build >"$TOOLS/build.log" 2>&1 ||
    stop "The build failed. Read $TOOLS/build.log"
  tool node scripts/apply-web-brand-assets.ts project-x apps/server/dist/client
}

# systemd reads % and \ in paths, and splits at spaces.
quoted() {
  local text=${1//\\/\\\\}
  text=${text//%/%%}
  printf '"%s"' "${text//\"/\\\"}"
}

write_service() {
  mkdir -p "$(dirname "$UNIT_FILE")" "$DATA"
  chmod 700 "$DATA"
  cat >"$UNIT_FILE" <<EOF
[Unit]
Description=Project X, for this user and this computer only
After=network-online.target

[Service]
ExecStart=$(quoted "$(node_home)/bin/node") $(quoted "$SOURCE/apps/server/dist/bin.mjs") serve --host $HOST --port $PORT --base-dir $(quoted "$DATA") $(quoted "$HOME")
WorkingDirectory=$HOME
Environment=$(quoted "PATH=$HOME/.local/bin:$(node_home)/bin:/usr/local/bin:/usr/bin:/bin")
Restart=on-failure
RestartSec=5
UMask=0077
# At each start the server prints a one-time sign-in address, which has no place in the system log.
StandardOutput=null
StandardError=journal
NoNewPrivileges=yes

[Install]
WantedBy=default.target
EOF
}

# Prints every address the port listens on. Only this computer's own may be there.
listeners() { ss -H -ltn "sport = :$PORT" | awk '{ print $4 }'; }

check_private() {
  local address found=""
  for address in $(listeners); do
    case "$address" in
      127.0.0.1:"$PORT" | "[::1]:$PORT") found=yes ;;
      *)
        systemctl --user stop "$UNIT" || true
        stop "Project X answered on $address, which other computers can reach. It was stopped."
        ;;
    esac
  done
  [ -n "$found" ]
}

start() {
  local tries
  systemctl --user daemon-reload
  systemctl --user enable "$UNIT" >/dev/null 2>&1
  systemctl --user restart "$UNIT"
  for ((tries = 0; tries < 60; tries += 1)); do
    if check_private; then break; fi
    sleep 1
  done
  check_private || stop "Project X did not start. To see why, run: ./scripts/project-x-server.sh run"
  # Without this, Linux stops the service when you sign out.
  loginctl enable-linger "$(id -un)" 2>/dev/null ||
    say "It stops when you sign out. An admin can change that with: sudo loginctl enable-linger $(id -un)"
}

set_up() {
  check_computer
  get_tools
  build
  write_service
  start
  say ""
  say "Project X runs, and only this computer can reach it (http://$HOST:$PORT)."
  say "To open it from your own computer, read docs/project-x-server.md, then run:"
  say "  ./scripts/project-x-server.sh pair"
}

case "${1:-}" in
  "") set_up ;;
  run)
    systemctl --user stop "$UNIT" 2>/dev/null || true
    project_x serve --host "$HOST" --port "$PORT" --base-dir "$DATA" "$HOME"
    ;;
  pair) project_x pair --base-dir "$DATA" "${@:2}" ;;
  status)
    if check_private; then
      say "Project X runs, and only this computer can reach it (http://$HOST:$PORT)."
    else
      say "Project X does not run."
    fi
    ;;
  remove)
    systemctl --user disable --now "$UNIT" 2>/dev/null || true
    rm -f "$UNIT_FILE"
    systemctl --user daemon-reload
    say "Stopped and removed. Your chats and settings are still in $DATA, and the tools in $TOOLS."
    ;;
  *) stop "Use: project-x-server.sh [pair | status | run | remove]" ;;
esac
