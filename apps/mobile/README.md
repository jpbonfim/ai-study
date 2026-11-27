# App Android (Capacitor)

O app é a mesma interface de `apps/web`, compilada com `vite build --mode native` e empacotada pelo
[Capacitor](https://capacitorjs.com) num projeto Android (`android/`). Em relação ao site, ele:

- é self-hosted: no primeiro acesso pede o **endereço do servidor**, o usuário e a senha, e guarda
  o servidor e um token (`POST /api/auth/token`) no aparelho, em vez do cookie. O mesmo APK
  serve para qualquer servidor;
- troca de conta ou de servidor saindo da sessão (*Minha Conta → Sair / Trocar conta ou
  servidor*): o login volta com o último servidor preenchido e atalhos para as contas já usadas;
- baixa matérias inteiras (resumos, questões, figuras e os arquivos originais do archive) para ler
  sem internet (página `/offline`, botão de download no menu lateral da matéria) e as atualiza
  sozinho quando abre conectado (cópias com mais de 12 h). As cópias são separadas por perfil
  (servidor + usuário) e continuam no aparelho ao trocar de conta;
- envia para a conta logada qualquer cópia do aparelho que não seja dela (baixada por outra
  conta ou servidor, ou compartilhada com você), com o mesmo protocolo do
  `scripts/sync_archive.py`: compara hashes, envia só o que mudou e apaga o que a cópia não tem,
  deixando a matéria no servidor igual à cópia (página `/offline`, seção *Enviar para esta conta*);
- abre offline com a última sessão confirmada, mostrando só as matérias baixadas;
- desenha atrás das barras do sistema (edge-to-edge), com o botão/gesto voltar fechando o menu
  antes de navegar.

## Onde fica cada parte

| Parte | Arquivos |
|---|---|
| Configuração do Capacitor | `capacitor.config.ts` |
| Projeto Android | `android/` (gerado por `cap add android`; `MainActivity.java` liga o edge-to-edge) |
| Serviços nativos da interface | `apps/web/src/platform/native/` (token, armazenamento, barras do sistema) |
| Cópias offline e envio (independente de plataforma, com testes) | `apps/web/src/offline/`, `apps/web/test/` |
| Telas | `apps/web/src/features/offline/` |
| API usada pelo app | `POST /api/auth/token`, `GET /api/documents/:owner/:slug/files`, `/api/sync/status` e `/api/sync/push`, CORS (`CORS_ALLOWED_ORIGINS`) |

Os pacotes `@capacitor/*` aparecem em `apps/web/package.json` (o JavaScript importa as APIs) e em
`apps/mobile/package.json` (o `cap sync` registra os plugins nativos a partir daqui), sempre com a
mesma versão; `test/capacitor-dependencies.test.ts` falha se divergirem. Para adicionar um plugin,
instale nos dois workspaces.

## Preparar o computador

1. **Node.js 24** e `npm install` na raiz do repositório.
2. **JDK 21** (`java -version`). No Ubuntu: `sudo apt install openjdk-21-jdk`.
3. **Android Studio** (`sudo snap install android-studio --classic` no Ubuntu). Na primeira
   execução, em *SDK Manager*, instale: *Android SDK Platform 37*, *Android SDK Build-Tools 36.0.0*,
   *Android SDK Platform-Tools* e *Android SDK Command-line Tools*. As versões do SDK usadas no
   build (`compileSdkVersion`, `targetSdkVersion` e `buildToolsVersion`) ficam em
   `android/variables.gradle`.
4. Variáveis de ambiente (ex.: `~/.zshrc`):
   ```bash
   export ANDROID_HOME="$HOME/Android/Sdk"
   export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin"
   ```
5. **Celular** (recomendado no lugar do emulador): ative as *Opções do desenvolvedor* e a
   *Depuração USB*, conecte por USB e confira com `adb devices`. No Linux, instale as regras udev:
   `sudo apt install android-sdk-platform-tools-common`.
   Para usar o **emulador**, crie um aparelho no *Device Manager* e, no Linux, adicione seu usuário
   ao grupo `kvm` (`sudo usermod -aG kvm $USER`, depois saia e entre na sessão).

## Servidor

O app funciona com qualquer servidor que tenha as rotas novas (faça o deploy desta branch antes) e
que aceite a origem do app no CORS: `CORS_ALLOWED_ORIGINS` no `.env` do servidor precisa conter
`https://localhost` (é o padrão quando a variável não existe). O endereço é digitado no app, no
primeiro login; nada do servidor vai no build.

## Gerar e instalar

```bash
npm run build:android                          # build web (modo native) + cap sync
npm run run:android --workspace @ai-study/mobile   # instala e abre no celular/emulador conectado
# ou abra no Android Studio e use o botão Run:
npm run open --workspace @ai-study/mobile
```

Depois de qualquer mudança em `apps/web`, rode `npm run build:android` de novo (a interface vai
dentro do APK). Mudanças só em `android/` não precisam de rebuild da web.

**Depurar:** com o app aberto no celular, acesse `chrome://inspect` no Chrome do computador e
clique em *inspect* na WebView do app (console, rede, DOM, armazenamento).

## Desenvolver contra o servidor local

O app é servido em `https://localhost` dentro do aparelho, então `localhost` não aponta para o seu
computador. No login, use o IP da máquina na rede (ex.: `http://192.168.0.10:3000`, ou
`http://10.0.2.2:3000` no emulador). Servidores `http://` (sem TLS) só funcionam num build que
libera esse tráfego:

```bash
npm run dev                                    # API em 0.0.0.0:3000 (HOST padrão)
CAP_ALLOW_CLEARTEXT=true npm run build:android
npm run run:android --workspace @ai-study/mobile
```

Um APK gerado com `CAP_ALLOW_CLEARTEXT=true` aceita servidores sem HTTPS, e o token e o conteúdo
trafegam sem criptografia. Para uso real, prefira servidores `https://` e um build sem essa
variável.

Para iterar mais rápido, o bundle nativo também roda no navegador do computador (os plugins do
Capacitor têm implementação web: token em `localStorage`, arquivos offline em IndexedDB). No login,
use `http://127.0.0.1:3000` como servidor:

```bash
CORS_ALLOWED_ORIGINS=http://localhost:5180 npm run dev --workspace @ai-study/server
cd apps/web && WEB_PORT=5180 npx vite --mode native
```

## APK de release (assinado)

1. Crie a chave de assinatura **uma única vez** e guarde-a com backup (sem ela não dá para
   publicar atualizações que o Android aceite por cima da versão instalada):
   ```bash
   keytool -genkeypair -v -keystore ~/chaves/caderno-release.jks -alias caderno \
     -keyalg RSA -keysize 4096 -validity 10000
   ```
2. Crie `apps/mobile/android/keystore.properties` (ignorado pelo git):
   ```properties
   storeFile=/home/<usuario>/chaves/caderno-release.jks
   storePassword=...
   keyAlias=caderno
   keyPassword=...
   ```
3. A cada versão, aumente `versionCode` (inteiro) e `versionName` em `android/app/build.gradle`.
4. Gere: `npm run build:android && npm run apk:release --workspace @ai-study/mobile`. O APK fica em
   `android/app/build/outputs/apk/release/app-release.apk` (e o `.aab` para a Play Store em
   `android/app/build/outputs/bundle/release/`). Para instalar direto: `adb install -r <apk>`.

## Ícone e tela de abertura

O ícone (livro aberto com marcador, nas cores do tema Papel) tem como fonte `icon/icon.svg`, no
canvas de 108 × 108 dos ícones adaptativos do Android. Ele é usado em três lugares, que precisam
continuar iguais ao SVG quando o desenho mudar:

- `android/app/src/main/res/drawable/ic_launcher_foreground.xml`: a frente do ícone adaptativo
  (Android 8+), um VectorDrawable com os mesmos `pathData` do SVG;
- `android/app/src/main/res/values/ic_launcher_background.xml`: a cor de fundo (`#8B3A2B`);
- `android/app/src/main/res/mipmap-*/ic_launcher.png` e `ic_launcher_round.png` (Android 7): o
  centro de 72 × 72 do SVG recortado em quadrado arredondado e em círculo, com 48, 72, 96, 144 e
  192 px (mdpi a xxxhdpi), gerados com qualquer conversor de SVG (Inkscape, navegador...).

A tela de abertura (`drawable*/splash.png`) ainda é a padrão do Capacitor.

## Limitações conhecidas

- O identificador do app é `ai.study` (`appId` em `capacitor.config.ts`, `applicationId` e
  `namespace` em `android/app/build.gradle`, pacote do `MainActivity.java` e `strings.xml`).
  Depois que alguém instalar o app, ele não pode mais mudar: um APK com outro identificador vira
  outro app, sem o login e as matérias baixadas.
- O conteúdo baixado não inclui as "tags de outros usuários" (só a própria matéria).
- A exportação ZIP da página de conta fica escondida no app (a WebView não faz downloads do
  navegador); a exportação HTML offline do site é substituída pelo download para o app.
- Não há checagem de compatibilidade de versão entre app e servidor: mantenha o servidor
  atualizado antes de distribuir um APK novo.
- O token fica nas preferências do app (área privada, sem backup do Android), sem criptografia
  adicional. Sair da sessão apaga o token; trocar de conta exige a senha de novo.
- Sem uma conta conectada, as cópias de outros perfis não abrem para leitura: entre na conta
  correspondente (precisa de rede) ou envie a cópia para a conta atual.
- O envio usa o limite de upload do sync no servidor (`MAX_UPLOAD_MB_ADMIN`, 100 MB por padrão)
  e monta o ZIP na memória do aparelho.
- Ainda não foi compilado nem testado em aparelho: o código nativo (`MainActivity`, Gradle) só
  foi gerado e revisado, e a interface foi testada com o bundle nativo no navegador.
