import type { SessionInfo } from '@ai-study/server/api-types';
import { api } from '../api/client';

export type SignInResult = { ok: true } | { ok: false; error: string };

/**
 * How the user signs in and out and how the current session is read. The website uses the
 * httpOnly session cookie; the Android app keeps a bearer token on the device.
 */
export interface AuthClient {
  /** The signed-in user; rejects with `ApiError` 401 when there is no valid session. */
  session(): Promise<SessionInfo>;
  /** Rejects only when the server could not be reached. */
  signIn(username: string, password: string): Promise<SignInResult>;
  signOut(): Promise<void>;
}

export const cookieAuthClient: AuthClient = {
  session: api.session,
  async signIn(username, password) {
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
