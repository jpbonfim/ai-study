#!/usr/bin/env bash
# ============================================================
# Servidor novo do zero: setup do VPS + deploy com o environment de produção
# ============================================================
# Uso:
#   scripts/bootstrap-vps.sh <destino-ssh>          # ex.: scripts/bootstrap-vps.sh root@meu-vps
#   SETUP_VPS_CONFIG=/caminho/setup-vps.conf PRODUCTION_ENV_FILE=/caminho/production.env \
#     scripts/bootstrap-vps.sh usuario@meu-vps
#
# 1. Valida aqui scripts/setup-vps.conf e scripts/production.env, antes de tocar no servidor.
# 2. Provisiona o VPS (scripts/setup-vps.sh).
# 3. Compila e ativa um release, instalando scripts/production.env como /opt/study-site/.env
#    (DEPLOY_ENV_FILE=... scripts/deploy.sh).
#
# Pode ser executado de novo (por exemplo, depois de uma falha): o setup confere o estado atual
# antes de mudar algo e o deploy só troca o .env se ele mudou (guardando o anterior em backups/).
# Para as atualizações seguintes, basta scripts/deploy.sh <destino-ssh>.
#
# Senhas: a senha SSH é pedida uma vez para tudo e, se o usuário não for root, a do sudo duas
# vezes (uma no setup, outra na ativação). Nenhuma senha é gravada.
# ============================================================
set -euo pipefail

DESTINATION="${1:?Uso: scripts/bootstrap-vps.sh <destino-ssh>}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export SETUP_VPS_CONFIG="${SETUP_VPS_CONFIG:-${SCRIPT_DIR}/setup-vps.conf}"
PRODUCTION_ENV_FILE="${PRODUCTION_ENV_FILE:-${SCRIPT_DIR}/production.env}"

echo "==> [1/3] Validando a configuração do servidor e o environment de produção..."
bash "${SCRIPT_DIR}/provision-vps.sh" --check-config
# shellcheck source=scripts/lib/production-env.sh
source "${SCRIPT_DIR}/lib/production-env.sh"
check_production_env "${PRODUCTION_ENV_FILE}" || exit 1
echo "    Environment de produção: ${PRODUCTION_ENV_FILE}"

# Opened here and reused by setup-vps.sh and deploy.sh (see scripts/lib/ssh-connection.sh).
# shellcheck source=scripts/lib/ssh-connection.sh
source "${SCRIPT_DIR}/lib/ssh-connection.sh"
trap ssh_connection_close EXIT
echo "    Conectando a ${DESTINATION}..."
ssh_connection_open "${DESTINATION}"
export SSH_CONTROL_PATH="${SSH_CONNECTION_CONTROL_PATH}"

echo ""
echo "==> [2/3] Setup do VPS..."
"${SCRIPT_DIR}/setup-vps.sh" "${DESTINATION}"

echo ""
echo "==> [3/3] Deploy com o environment de produção..."
DEPLOY_ENV_FILE="${PRODUCTION_ENV_FILE}" "${SCRIPT_DIR}/deploy.sh" "${DESTINATION}"

if ssh "${SSH_OPTIONS[@]}" "${DESTINATION}" 'test -f /var/run/reboot-required'; then
  echo ""
  echo "As atualizações do sistema pedem reinicialização: ssh ${DESTINATION} sudo reboot"
  echo "(o serviço e o Caddy sobem sozinhos depois do boot)."
fi
