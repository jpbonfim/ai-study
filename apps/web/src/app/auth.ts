import type { SessionInfo } from '@ai-study/server/api-types';
import { api } from '../api/client';

export type SignInResult = { ok: true } | { ok: false; error: string };

export interface SignInRequest {
  username: string;
  password: string;
  /** Server address typed by the user (only where the platform lets the user choose it). */
  server?: string;
}

/** An account already used on this device, offered to fill the sign-in form. */
export interface RecentAccount {
  server: string;
  username: string;
  displayName: string;
}

/** Sign-in against a server the user chooses (the self-hosted Android app). */
export interface ServerChoice {
  /** Server of the last sign-in, to prefill the form. */
  lastServer(): string | null;
  recentAccounts(): RecentAccount[];
  /** Server of the current session. */
  currentServer(): string | null;
}

/**
 * How the user signs in and out and how the current session is read. The website uses the
 * httpOnly session cookie of its own server; the Android app keeps a bearer token for the server
 * the user chose.
 */
export interface AuthClient {
  /** The signed-in user; rejects with `ApiError` 401 when there is no valid session. */
  session(): Promise<SessionInfo>;
  /** Rejects only when the server could not be reached. */
  signIn(request: SignInRequest): Promise<SignInResult>;
  signOut(): Promise<void>;
  /** Present when the user picks the server at sign-in. */
  readonly serverChoice?: ServerChoice;
}

export const cookieAuthClient: AuthClient = {
  session: api.session,
  async signIn({ username, password }) {
    const res = await api.login(username, password);
    const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
    return res.ok && data.success ? { ok: true } : { ok: false, error: data.error || '' };
  },
  async signOut() {
    await api.logout();
  },
};

let client: AuthClient = cookieAuthClient;

export function setAuthClient(next: AuthClient): void {
  client = next;
}

export function authClient(): AuthClient {
  return client;
}
