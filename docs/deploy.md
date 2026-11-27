# Runbook de deploy

O build roda na sua máquina; o VPS só recebe um release pronto, instala 6 pacotes de runtime e
reinicia o serviço. Nada aqui foi executado no servidor ainda.

## Layout no servidor

```
/opt/study-site/
├── .env                 # configuração (DATA_DIR=./data — caminhos relativos partem daqui)
├── data/                # study.db + archives/<userId>/ (inalterados pela migração)
├── releases/<id>/       # um diretório por release (server.mjs, web/, node_modules/, activate.sh...)
├── app -> releases/<id> # release ativo (systemd e Caddy apontam para cá)
├── backups/             # study-<data>.db (10 últimos por padrão) e units systemd anteriores
└── site/, scripts/ ...  # checkout git da versão Astro (não é mais usado, fica para rollback)
```

- **systemd** (`study-site.service`): `node /opt/study-site/app/server.mjs`, com
  `APP_ROOT=/opt/study-site` e `EnvironmentFile=/opt/study-site/.env`.
- **Caddy**: serve `app/web` (SPA) e encaminha `/api/*` e `/admin/api/*` para `127.0.0.1:3000`.

## App Android

O app (`apps/mobile`) não é publicado pelo deploy: ele chama a API deste servidor de outra origem
(`https://localhost`, dentro do aparelho) com um token. Para isso o `.env` do servidor precisa
liberar essa origem em `CORS_ALLOWED_ORIGINS` (padrão `https://localhost`; vazio desliga). O Caddy
encaminha `/api/*` sem mudanças, inclusive as requisições `OPTIONS` de preflight. Faça o deploy do
servidor antes de distribuir um APK que dependa de rotas novas.

## Servidor novo em um comando

`scripts/bootstrap-vps.sh <usuario>@<ip>` faz o setup (abaixo) e o primeiro deploy em seguida,
instalando o environment de produção `scripts/production.env` como `/opt/study-site/.env`. As duas
configurações são validadas na sua máquina antes de qualquer mudança no servidor, e a senha SSH é
pedida uma única vez (a do sudo, uma vez no setup e outra na ativação).

```bash
cp scripts/setup-vps.conf.example scripts/setup-vps.conf      # SITE_ADDRESS, PORTS...
cp scripts/production.env.example scripts/production.env      # ADMIN_PASSWORD (openssl rand -base64 24)
scripts/bootstrap-vps.sh <usuario>@<ip-novo>
```

Nenhum dos dois arquivos é versionado. O `production.env` precisa de uma `ADMIN_PASSWORD` com pelo
menos 12 caracteres (o admin é criado com ela na primeira inicialização), `HOST=127.0.0.1` e
`PORT=3000` (o Caddy encaminha para lá). Pode rodar de novo depois de uma falha. Se o `.env` do
servidor for diferente do local, o anterior fica em `backups/env.<data>`. Para atualizar o
environment em um deploy normal: `DEPLOY_ENV_FILE=scripts/production.env scripts/deploy.sh
<usuario>@<ip>`.

## Servidor novo, passo a passo (ou migração para outro VPS)

`scripts/setup-vps.sh <usuario>@<ip>` roda na sua máquina: valida a configuração, envia
`scripts/provision-vps.sh` ao servidor por SSH, executa com sudo e apaga os arquivos enviados. O
provisionamento prepara um Ubuntu 24/26 limpo: pacotes base e atualizações automáticas de
segurança, swap (2 GiB por padrão) com `vm.swappiness=10`, limite de 200 MB para o journald,
Node.js 24, Caddy com o Caddyfile já preenchido, firewall UFW, o usuário `study` e os diretórios de
`/opt/study-site`. Pode ser rodado de novo sem estragar nada.

1. **Configuração** (na sua máquina): `scripts/setup-vps.conf`, que não é versionado.
   ```bash
   cp scripts/setup-vps.conf.example scripts/setup-vps.conf
   # preencha SITE_ADDRESS (IP ou domínio), PORTS (portas extras a abrir no firewall) e, se a
   # 443 já for de outro serviço, HTTPS_PORT
   ```
2. **Setup**:
   ```bash
   scripts/setup-vps.sh <usuario>@<ip-novo>
   ```
3. **Dados** (só na migração): pare o serviço no servidor antigo e copie `.env` e `data/` para
   `/opt/study-site/` no novo (`sudo chown -R study:study /opt/study-site/data`). Confira no `.env`
   `HOST=127.0.0.1` (a API fica atrás do Caddy).
4. **Deploy**: `scripts/deploy.sh <usuario>@<ip-novo>` (a unit systemd é instalada aqui).

**Firewall.** O UFW libera só o SSH (a porta é lida do `sshd` antes de ativar o firewall, para não
derrubar a sessão), 80/tcp e `HTTPS_PORT` (tcp, e udp para HTTP/3) para o Caddy e as portas de `PORTS`. Regras
que já existiam são mantidas e o script não toca no Docker. Portas publicadas por containers Docker
são abertas pelas regras do próprio Docker e não passam pelo UFW; o script as lista no fim da etapa
de firewall para conferência. `ALLOW_FORWARDING=true` (padrão) libera o encaminhamento de pacotes
para serviços que roteiam tráfego pelo servidor; `false` é mais restrito (containers Docker
continuam com as regras próprias). Nenhum outro serviço pode usar 80/tcp ou `HTTPS_PORT` (tcp/udp): o
script recusa essas portas em `PORTS` e para antes de instalar o Caddy se elas estiverem ocupadas.

**Porta HTTPS.** `HTTPS_PORT` é 443 por padrão. Se outro serviço precisa da 443 (um proxy
VLESS/Reality, por exemplo), escolha outra porta, como 8443: o Caddyfile gerado ganha
`https_port 8443`, o site passa a ser `https://<SITE_ADDRESS>:8443` e a 443 pode entrar em `PORTS`
para o outro serviço. A 80/tcp continua com o Caddy, que redireciona `http://` para a porta nova e,
com domínio, atende a validação do Let's Encrypt por ela.

## Primeira subida (migração da versão Astro)

1. **Backup manual antes de tudo** (no VPS):
   ```bash
   sudo systemctl stop study-site
   sudo tar czf /root/study-site-antes-do-rewrite.tgz -C /opt/study-site data .env
   sudo systemctl start study-site
   ```
2. **Ajuste o `.env`** (no VPS): a versão Astro resolvia caminhos a partir de `site/`
   (`DATA_DIR=../data`); a nova resolve a partir de `/opt/study-site`. Troque para:
   ```env
   DATA_DIR=./data
   ```
   (`SERVER_CACHE_TTL_DAYS` não é mais usada e pode ser apagada.) O `activate.sh` se recusa a
   continuar se `DATA_DIR` apontar para um lugar sem `study.db` enquanto `data/study.db` existir.
3. **Instale o rsync** se ainda não houver: `sudo apt-get install -y rsync`.
4. **Deploy** (na sua máquina, a partir da branch a publicar):
   ```bash
   scripts/deploy.sh <usuario>@<ip-do-vps>
   ```
   O `activate.sh` faz backup do banco, instala a unit nova (guardando a do Astro em
   `backups/study-site.service.<data>`), aponta `app` para o release, reinicia e verifica
   `GET /api/session`. Se o serviço não subir, volta sozinho para a unit e o release anteriores.
   A migration `0000` adota o schema atual sem alterá-lo; a `0001` remove a tabela
   `compiled_mdx_cache` (o cache agora fica no navegador).
5. **Troque o Caddyfile** para servir o SPA estático:
   ```bash
   scp scripts/Caddyfile.example <usuario>@<ip-do-vps>:/tmp/Caddyfile
   # no VPS: troque 203.0.113.10 no arquivo pelo IP do VPS (ou pelo domínio, sem "tls internal")
   sudo cp /tmp/Caddyfile /etc/caddy/Caddyfile
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```
6. **Confira**: login, uma disciplina com capítulos, uma questão, upload/download em `/conta`,
   o admin e o sync (`python3 scripts/sync_archive.py --dry-run`).

## Atualizações

```bash
scripts/deploy.sh <usuario>@<ip-do-vps>
```

A senha SSH é pedida uma vez por deploy (todas as etapas usam a mesma conexão) e, se o usuário não
for root, a do sudo mais uma vez, na ativação. Para não digitar a senha SSH, instale sua chave no
servidor uma única vez: `ssh-copy-id <usuario>@<ip-do-vps>`.

Cada release é identificado por data e commit (`20261025-101500-abc1234567`); com alterações não
commitadas o id ganha o sufixo `-dirty`. Os 5 releases mais recentes (contando o ativo) e os 10 últimos backups do banco ficam no servidor;
para mudar, defina `DEPLOY_KEEP_RELEASES` e `DEPLOY_KEEP_BACKUPS` no `.env` do servidor (mínimo 1).
O backup cobre só o `study.db`; os arquivos em `data/archives/` não são copiados pelo deploy.

## Rollback

- **Para um release anterior** (no VPS):
  ```bash
  ls -1t /opt/study-site/releases/
  sudo bash /opt/study-site/releases/<id-anterior>/activate.sh
  ```
- **Restaurar o banco** (só se um release tiver gravado dados incompatíveis):
  ```bash
  sudo systemctl stop study-site
  sudo cp /opt/study-site/backups/study-<data>.db /opt/study-site/data/study.db
  sudo rm -f /opt/study-site/data/study.db-wal /opt/study-site/data/study.db-shm
  sudo chown study:study /opt/study-site/data/study.db
  sudo systemctl start study-site
  ```
- **Voltar para a versão Astro**: o checkout em `/opt/study-site/site` continua intacto (o deploy
  novo não mexe nele; não rode `git pull` nele depois que o rewrite entrar na `main`).
  ```bash
  sudo cp /opt/study-site/backups/study-site.service.<data> /etc/systemd/system/study-site.service
  sudo systemctl daemon-reload
  # no .env, volte DATA_DIR=../data (a versão Astro resolve a partir de site/)
  sudo bash /opt/study-site/scripts/deploy.sh   # deploy antigo: build do Astro no VPS
  ```
  O Astro recria `compiled_mdx_cache` sozinho; a tabela `schema_migrations` é ignorada por ele.
  Restaure também o Caddyfile antigo (proxy de tudo para a porta 3000).

## Notas

- **Memória/CPU**: o servidor não renderiza mais markdown, KaTeX nem Shiki — isso roda no
  navegador. Arquivos estáticos ficam com o Caddy, com cache imutável para `/assets/*`.
- **Sem Caddy** (teste local de produção): `WEB_DIST_DIR=apps/web/dist npm start` serve o SPA
  pelo próprio Node.
- **Archive local**: em produção (`NODE_ENV=production`, definido pela unit) o `archive/` local
  nunca é usado, a menos que `ENABLE_LOCAL_ARCHIVE=true`.
