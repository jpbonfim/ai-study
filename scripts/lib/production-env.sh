# shellcheck shell=bash
# ============================================================
# Validation of the production .env sent to the server (see scripts/production.env.example)
# ============================================================
# check_production_env <file> prints every problem found to stderr and returns 1 if there is any.
# Run on this machine, before anything is changed on the server.
# ============================================================

# Last value of KEY in the file (without surrounding quotes), or empty.
production_env_value() {
  local file="$1" key="$2" value
  value="$(grep -E "^[[:space:]]*${key}=" "${file}" | tail -n 1 | cut -d= -f2- || true)"
  value="${value%\"}"
  value="${value#\"}"
  value="${value%\'}"
  value="${value#\'}"
  echo "${value}"
}

check_production_env() {
  local file="$1" problems=() password host port local_archive
  if [ ! -f "${file}" ]; then
    echo "[-] Environment de produção não encontrado: ${file}
    Copie scripts/production.env.example para ${file} e preencha ADMIN_PASSWORD." >&2
    return 1
  fi

  # Only used on the first start, to create the admin; it must not be the development default.
  password="$(production_env_value "${file}" ADMIN_PASSWORD)"
  if [ -z "${password}" ]; then
    problems+=("ADMIN_PASSWORD vazio (gere uma com: openssl rand -base64 24).")
  elif [ "${password}" = "admin123" ] || [ "${#password}" -lt 12 ]; then
    problems+=("ADMIN_PASSWORD fraca: use pelo menos 12 caracteres e não o padrão admin123.")
  fi

  # The API stays behind Caddy, which proxies to 127.0.0.1:3000 (Caddyfile.example).
  host="$(production_env_value "${file}" HOST)"
  case "${host}" in
    "" | 127.0.0.1 | localhost) ;;
    *) problems+=("HOST=${host}: em produção a API escuta só em 127.0.0.1 (o Caddy faz o proxy).") ;;
  esac
  port="$(production_env_value "${file}" PORT)"
  case "${port}" in
    "" | 3000) ;;
    *) problems+=("PORT=${port}: o Caddyfile encaminha para a porta 3000.") ;;
  esac

  local_archive="$(production_env_value "${file}" ENABLE_LOCAL_ARCHIVE)"
  case "${local_archive}" in
    true | 1) problems+=("ENABLE_LOCAL_ARCHIVE=${local_archive}: o archive local não existe no servidor.") ;;
  esac

  [ "${#problems[@]}" -eq 0 ] && return 0
  echo "[-] Problemas em ${file}:" >&2
  printf '    - %s\n' "${problems[@]}" >&2
  return 1
}
