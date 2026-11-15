# shellcheck shell=bash
# ============================================================
# Shared SSH connection to the VPS (OpenSSH multiplexing), sourced by the scripts in scripts/
# ============================================================
# ssh_connection_open <destination> sets SSH_OPTIONS, to be passed to every ssh/scp/rsync call,
# so the SSH password is asked only once.
#
# When SSH_CONTROL_PATH points to a live connection to the same destination (opened by a caller
# such as bootstrap-vps.sh), it is reused and left open for that caller; otherwise a new one is
# opened here and closed by ssh_connection_close.
# ============================================================

SSH_OPTIONS=()
SSH_CONNECTION_DESTINATION=""
SSH_CONNECTION_CONTROL_PATH=""
SSH_CONNECTION_DIR=""

ssh_connection_open() {
  SSH_CONNECTION_DESTINATION="$1"
  if [ -n "${SSH_CONTROL_PATH:-}" ] \
    && ssh -o "ControlPath=${SSH_CONTROL_PATH}" -O check "${SSH_CONNECTION_DESTINATION}" 2>/dev/null; then
    SSH_CONNECTION_CONTROL_PATH="${SSH_CONTROL_PATH}"
    SSH_OPTIONS=(-o "ControlPath=${SSH_CONNECTION_CONTROL_PATH}")
    return
  fi
  SSH_CONNECTION_DIR="$(mktemp -d)"
  SSH_CONNECTION_CONTROL_PATH="${SSH_CONNECTION_DIR}/connection"
  SSH_OPTIONS=(-o "ControlPath=${SSH_CONNECTION_CONTROL_PATH}")
  ssh "${SSH_OPTIONS[@]}" -o ControlMaster=yes -o ServerAliveInterval=30 -fN "${SSH_CONNECTION_DESTINATION}"
}

# Closes the connection only if ssh_connection_open opened it (a reused one belongs to the caller).
ssh_connection_close() {
  [ -n "${SSH_CONNECTION_DIR}" ] || return 0
  ssh "${SSH_OPTIONS[@]}" -O exit "${SSH_CONNECTION_DESTINATION}" 2>/dev/null || true
  rm -rf "${SSH_CONNECTION_DIR}"
  SSH_CONNECTION_DIR=""
}
