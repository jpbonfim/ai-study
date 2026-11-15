#!/usr/bin/env bash
# ============================================================
# Deploy: compila um release nesta máquina e o ativa no VPS
# ============================================================
# Uso:
#   scripts/deploy.sh <destino-ssh>          # ex.: scripts/deploy.sh root@meu-vps
#   APP_DIR=/opt/study-site scripts/deploy.sh usuario@meu-vps
#   DEPLOY_ENV_FILE=scripts/production.env scripts/deploy.sh usuario@meu-vps
#
# O build (TypeScript, Vite, esbuild) roda aqui; o VPS só recebe os arquivos prontos, instala
# 6 pacotes de runtime e reinicia o serviço (veja scripts/activate-release.sh e docs/deploy.md).
# O usuário SSH precisa de sudo no servidor (ou ser root).
#
# DEPLOY_ENV_FILE (opcional): environment de produção validado aqui e instalado como
# ${APP_DIR}/.env antes da ativação; se o do servidor for diferente, o anterior vai para
# ${APP_DIR}/backups/env.<data>. Sem ele, o .env do servidor fica como está.
#
# Senhas: a senha SSH é pedida uma vez (todas as etapas reaproveitam a mesma conexão) e, se o
# usuário não for root, a do sudo também uma vez, na ativação. Nenhuma senha é gravada.
# ============================================================
set -euo pipefail

DESTINATION="${1:?Uso: scripts/deploy.sh <destino-ssh>}"
APP_DIR="${APP_DIR:-/opt/study-site}"
DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [ -n "${DEPLOY_ENV_FILE}" ]; then
  # shellcheck source=scripts/lib/production-env.sh
  source "${SCRIPT_DIR}/lib/production-env.sh"
  check_production_env "${DEPLOY_ENV_FILE}" || exit 1
fi

# One authenticated SSH connection shared by every step (see scripts/lib/ssh-connection.sh).
# shellcheck source=scripts/lib/ssh-connection.sh
source "${SCRIPT_DIR}/lib/ssh-connection.sh"
ENV_UPLOAD=""
cleanup() {
  if [ -n "${ENV_UPLOAD}" ]; then
    # Normally consumed by the activation step; removed here if it did not run.
    # shellcheck disable=SC2029 # ENV_UPLOAD is expanded here on purpose
    ssh "${SSH_OPTIONS[@]}" "${DESTINATION}" "rm -f \"\$HOME/${ENV_UPLOAD}\"" 2>/dev/null || true
  fi
  ssh_connection_close
}
trap cleanup EXIT

echo "==> [1/4] Conectando a ${DESTINATION}..."
ssh_connection_open "${DESTINATION}"

echo "==> [2/4] Compilando o release localmente..."
RELEASE_DIR="$(cd "${ROOT_DIR}" && node scripts/build-release.mjs)"
RELEASE_ID="$(basename "${RELEASE_DIR}")"
[ -f "${RELEASE_DIR}/server.mjs" ] || { echo "[-] Build do release falhou." >&2; exit 1; }

# Uploaded without sudo to the SSH user's home, then moved into place by the activation step,
# so sudo runs only once, in an interactive terminal.
UPLOAD_DIR=".study-site-upload-${RELEASE_ID}"
echo "==> [3/4] Enviando ${RELEASE_ID} para ${DESTINATION}..."
rsync -az --delete -e "ssh ${SSH_OPTIONS[*]}" "${RELEASE_DIR}/" "${DESTINATION}:${UPLOAD_DIR}/"
if [ -n "${DEPLOY_ENV_FILE}" ]; then
  ENV_UPLOAD="${UPLOAD_DIR}.env"
  # Written with umask 077: the file holds the admin password.
  # shellcheck disable=SC2029 # ENV_UPLOAD is expanded here on purpose
  ssh "${SSH_OPTIONS[@]}" "${DESTINATION}" "umask 077 && cat > \"\$HOME/${ENV_UPLOAD}\"" < "${DEPLOY_ENV_FILE}"
  echo "    Environment de produção: ${DEPLOY_ENV_FILE}"
fi

echo "==> [4/4] Ativando em ${APP_DIR}/releases/${RELEASE_ID}..."
# $HOME is expanded by the SSH user's shell; $1-$4 by the root shell started by sudo.
# $4 (the uploaded .env) is empty when DEPLOY_ENV_FILE is not set. The .env is root:study 640:
# systemd reads it as root and the server (user study) reads it again on startup.
ssh "${SSH_OPTIONS[@]}" -t "${DESTINATION}" "sudo sh -c '
  set -e
  if [ -n \"\$4\" ]; then
    if [ -f \"\$1/.env\" ] && ! cmp -s \"\$4\" \"\$1/.env\"; then
      mkdir -p \"\$1/backups\"
      previous=\"\$1/backups/env.\$(date +%Y%m%d-%H%M%S)\"
      cp -p \"\$1/.env\" \"\$previous\"
      echo \"    .env anterior guardado em \$previous\"
    fi
    install -m 640 -o root -g study \"\$4\" \"\$1/.env\"
    rm -f \"\$4\"
    echo \"    .env de produção instalado.\"
  fi
  mkdir -p \"\$1/releases\"
  rm -rf \"\$1/releases/\$2\"
  mv \"\$3\" \"\$1/releases/\$2\"
  exec bash \"\$1/releases/\$2/activate.sh\"
' sh '${APP_DIR}' '${RELEASE_ID}' \"\$HOME/${UPLOAD_DIR}\" ${ENV_UPLOAD:+\"\$HOME/${ENV_UPLOAD}\"}"
