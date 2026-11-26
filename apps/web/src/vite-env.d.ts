/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Server the Android app talks to (e.g. `https://estudos.example.com`); required in `--mode native`. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
