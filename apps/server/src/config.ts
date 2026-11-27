import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const intFromEnv = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((value) => {
      const parsed = Number.parseInt(value ?? '', 10);
      return Number.isNaN(parsed) ? fallback : parsed;
    });

const envSchema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: intFromEnv(3000),
  DATA_DIR: z.string().default('./data'),
  /** Optional: directory with the built SPA (apps/web/dist) to serve from this process. */
  WEB_DIST_DIR: z.string().optional(),
  /**
   * Local archive overlay: one user's archive is read from a local folder (the skills' archive/)
   * instead of DATA_DIR. On by default outside production, as in the Astro site.
   */
  ENABLE_LOCAL_ARCHIVE: z.string().optional(),
  LOCAL_ARCHIVE_DIR: z.string().default('archive'),
  LOCAL_ARCHIVE_USER_ID: intFromEnv(1),

  ADMIN_USERNAME: z.string().default('admin'),
  ADMIN_PASSWORD: z.string().default('admin123'),
  ADMIN_DISPLAY_NAME: z.string().default('Administrador'),

  SESSION_MAX_AGE_DAYS: intFromEnv(7),
  LOGIN_MAX_ATTEMPTS: intFromEnv(5),
  LOGIN_WINDOW_MINUTES: intFromEnv(15),
  LOG_RETENTION_DAYS: intFromEnv(90),
  MAX_UPLOAD_MB_NORMAL: intFromEnv(50),
  MAX_UPLOAD_MB_ADMIN: intFromEnv(100),
  CLIENT_CACHE_TTL_MINUTES: intFromEnv(1440),
  CLIENT_CACHE_MAX_ENTRIES: intFromEnv(50),
  /** Comma-separated origins allowed to call the API cross-origin (default: the Android app). */
  CORS_ALLOWED_ORIGINS: z.string().default('https://localhost'),
});

export interface AppConfig {
  host: string;
  port: number;
  dataDir: string;
  databasePath: string;
  webDistDir: string | null;
  localArchive: { dir: string; userId: number } | null;
  /** Directory of the built-in example subject, or null when it is not available. */
  exampleSubjectDir: string | null;
  initialAdmin: { username: string; password: string; displayName: string };
  sessionMaxAgeMs: number;
  loginRateLimit: { maxAttempts: number; windowMs: number };
  logRetentionDays: number;
  maxUploadBytes: { normal: number; admin: number };
  clientCache: { ttlMinutes: number; maxEntries: number };
  corsAllowedOrigins: string[];
}

/**
 * The example subject ships next to the server code: `src/example-subject` in development, copied
 * to `dist/example-subject` by the build and to the release root next to `server.mjs`.
 */
const BUNDLED_EXAMPLE_SUBJECT_DIR = fileURLToPath(new URL('./example-subject', import.meta.url));

/** Loads `<root>/.env` into process.env (without overriding variables already set). */
export function loadEnvFile(envPath: string): void {
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
}

/** Explicit ENABLE_LOCAL_ARCHIVE wins; otherwise the overlay is used outside production when the folder exists. */
function localArchiveEnabled(flag: string | undefined, nodeEnv: string | undefined, dir: string): boolean {
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return nodeEnv !== 'production' && fs.existsSync(dir) && fs.statSync(dir).isDirectory();
}

function existingDir(dir: string): string | null {
  return fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? dir : null;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): AppConfig {
  const parsed = envSchema.parse(env);
  const resolve = (p: string) => (path.isAbsolute(p) ? p : path.resolve(cwd, p));
  const dataDir = resolve(parsed.DATA_DIR);
  const mb = 1024 * 1024;

  return {
    host: parsed.HOST,
    port: parsed.PORT,
    dataDir,
    databasePath: path.join(dataDir, 'study.db'),
    webDistDir: parsed.WEB_DIST_DIR ? resolve(parsed.WEB_DIST_DIR) : null,
    localArchive: localArchiveEnabled(parsed.ENABLE_LOCAL_ARCHIVE, env.NODE_ENV, resolve(parsed.LOCAL_ARCHIVE_DIR))
      ? { dir: resolve(parsed.LOCAL_ARCHIVE_DIR), userId: parsed.LOCAL_ARCHIVE_USER_ID }
      : null,
    exampleSubjectDir: existingDir(BUNDLED_EXAMPLE_SUBJECT_DIR),
    initialAdmin: {
      username: parsed.ADMIN_USERNAME.trim(),
      password: parsed.ADMIN_PASSWORD,
      displayName: parsed.ADMIN_DISPLAY_NAME.trim(),
    },
    sessionMaxAgeMs: parsed.SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000,
    loginRateLimit: { maxAttempts: parsed.LOGIN_MAX_ATTEMPTS, windowMs: parsed.LOGIN_WINDOW_MINUTES * 60 * 1000 },
    logRetentionDays: parsed.LOG_RETENTION_DAYS,
    maxUploadBytes: { normal: parsed.MAX_UPLOAD_MB_NORMAL * mb, admin: parsed.MAX_UPLOAD_MB_ADMIN * mb },
    clientCache: { ttlMinutes: parsed.CLIENT_CACHE_TTL_MINUTES, maxEntries: parsed.CLIENT_CACHE_MAX_ENTRIES },
    corsAllowedOrigins: parsed.CORS_ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  };
}
