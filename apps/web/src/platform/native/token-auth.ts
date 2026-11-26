import type { TokenLogin } from '@ai-study/server/api-types';
import { ApiError, api } from '../../api/client';
import { NetworkError } from '../../api/transport';
import type { AuthClient } from '../../app/auth';
import type { DeviceCredentials } from './device-credentials';

/**
 * Sessions of the Android app: a bearer token obtained from `POST /api/auth/token`. Without
 * network the last confirmed session is used, so downloaded subjects stay readable offline; a
 * 401 from the server (expired or revoked session) signs the user out of the device.
 */
export function createTokenAuthClient(credentials: DeviceCredentials): AuthClient {
  return {
    async session() {
      if (!credentials.token) throw new ApiError(401, 'Sessão não iniciada neste aparelho.');
      try {
        const session = await api.session();
        await credentials.rememberSession(session);
        return session;
      } catch (err) {
        if (err instanceof NetworkError && credentials.lastSession) return credentials.lastSession;
        if (err instanceof ApiError && err.status === 401) await credentials.clear();
        throw err;
      }
    },

    async signIn(username, password) {
      const res = await api.tokenLogin(username, password);
      const data = (await res.json().catch(() => ({}))) as Partial<TokenLogin> & { error?: string };
      if (!res.ok || !data.token) return { ok: false, error: data.error || '' };
      await credentials.saveToken(data.token);
      return { ok: true };
    },

    async signOut() {
      try {
        await api.logout();
      } catch (err) {
        // Offline: the session expires on the server by itself; the device forgets it now.
        if (!(err instanceof NetworkError)) throw err;
      } finally {
        await credentials.clear();
      }
    },
  };
}
