#!/bin/bash
# Turns a new, empty Ubuntu computer in the cloud into an always-on Project X.
#
# Paste this whole file into the "cloud-init script" box while you create the computer. It runs once,
# by itself, as the administrator. It makes a user "projectx" that has no admin rights, and sets up
# Project X for that user with scripts/project-x-server.sh. It also adds Tailscale, which stays off
# until you sign in to it. It opens nothing to the internet and holds no secret. See
# docs/project-x-server.md.
#
# To see how far it is: sudo tail -f /var/log/project-x-setup.log
set -euo pipefail

REPO="${PROJECT_X_REPO:-https://github.com/micahbank2/project-x.git}"
REF="${PROJECT_X_REF:-smart-home}"
WHO="projectx"
LOG="/var/log/project-x-setup.log"

[ "$(id -u)" = "0" ] || {
  echo "Run this as the administrator, on a new computer only." >&2
  exit 1
}
touch "$LOG"
chmod 600 "$LOG"
exec > >(tee -a "$LOG") 2>&1
trap 'echo "SETUP FAILED at line $LINENO."' ERR

export DEBIAN_FRONTEND=noninteractive
# A new computer can still be busy with its own first updates.
apt-get -o DPkg::Lock::Timeout=600 update -q
apt-get -o DPkg::Lock::Timeout=600 install -y -q git curl tar python3 build-essential

id "$WHO" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$WHO"
HOME_OF=$(getent passwd "$WHO" | cut -d: -f6)

# The cloud gave your key to its own first user. The same key opens this one.
for keys in /home/ubuntu/.ssh/authorized_keys /home/opc/.ssh/authorized_keys; do
  [ -s "$keys" ] || continue
  install -d -m 700 -o "$WHO" -g "$WHO" "$HOME_OF/.ssh"
  install -m 600 -o "$WHO" -g "$WHO" "$keys" "$HOME_OF/.ssh/authorized_keys"
  break
done

# The build needs 6.5 GB of memory. Swap is disk space used as slow memory.
if [ "$(awk '/^(MemTotal|SwapTotal):/ { t += $2 } END { print int(t / 1024) }' /proc/meminfo)" -lt 6500 ] &&
  [ ! -e /swapfile ]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >>/etc/fstab
fi

# Lets this user's programs run while nobody is signed in.
loginctl enable-linger "$WHO"
RUNTIME="/run/user/$(id -u "$WHO")"
for ((tries = 0; tries < 30; tries += 1)); do
  [ -S "$RUNTIME/bus" ] && break
  sleep 1
done

as_user() {
  runuser -u "$WHO" -- env -i HOME="$HOME_OF" USER="$WHO" LOGNAME="$WHO" LANG=C.UTF-8 \
    PATH="$HOME_OF/.local/bin:/usr/local/bin:/usr/bin:/bin" XDG_RUNTIME_DIR="$RUNTIME" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=$RUNTIME/bus" bash -o pipefail -c "cd ~ && $1"
}

[ -d "$HOME_OF/project-x" ] || as_user "git init -q project-x && git -C project-x remote add origin '$REPO'"
as_user "cd project-x && git fetch -q --depth 1 origin '$REF' && git checkout -q -B always-on FETCH_HEAD"
as_user "cd project-x && ./scripts/project-x-server.sh"
as_user "command -v claude >/dev/null || curl -fsSL https://claude.ai/install.sh | bash"

# Tailscale is a private network between your own devices, so your phone can open Project X.
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh

# The administrator owns this command and Tailscale's settings. The AI runs as another user, so it
# can neither change them nor put Project X on the open internet.
cat >/usr/local/sbin/project-x-phone <<'PHONE'
#!/bin/bash
# Lets your own devices open Project X over Tailscale, and prints a one-time sign-in address.
# Run it as the administrator: sudo project-x-phone
set -euo pipefail
[ "$(id -u)" = "0" ] || {
  echo "Run it like this: sudo project-x-phone" >&2
  exit 1
}

is_public() {
  tailscale funnel status --json |
    python3 -c 'import json, sys; sys.exit(not any((json.load(sys.stdin).get("AllowFunnel") or {}).values()))'
}

if ! tailscale status >/dev/null 2>&1; then
  echo "Open the link below on your phone or computer, and sign in to Tailscale."
  tailscale up --hostname=project-x --qr
fi
if is_public; then
  tailscale funnel reset
  echo "Funnel had put this computer on the open internet. It is off now."
fi
tailscale serve --bg 47830
if is_public; then
  tailscale serve reset
  echo "Stopped: Project X would be on the open internet." >&2
  exit 1
fi
echo
echo "Open this once, on a phone or computer that is signed in to the same Tailscale account:"
cd /
sudo -iu projectx ./project-x/scripts/project-x-server.sh pair --tailscale
PHONE
chown root:root /usr/local/sbin/project-x-phone
chmod 755 /usr/local/sbin/project-x-phone

echo "SETUP DONE. Two steps are left, and each asks you to sign in once:"
echo "  1. Claude:     sudo -iu $WHO claude"
echo "  2. Your phone: sudo project-x-phone"
