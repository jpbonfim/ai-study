import type { TokenLogin } from '@ai-study/server/api-types';
import { ApiError, api } from '../../api/client';
import { NetworkError } from '../../api/transport';
import type { AuthClient } from '../../app/auth';
import type { DeviceAccounts } from './device-accounts';

/**
 * Canonical form of a server address typed by the user: its origin (`https://` when no scheme is
 * given). The API lives at the server root, so any path is dropped. Null when not an address.
 */
export function normalizeServerUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

function unreachableMessage(server: string): string {
  const hint = server.startsWith('http://')
    ? ' Servidores sem HTTPS só funcionam em builds com CAP_ALLOW_CLEARTEXT=true; prefira https://.'
    : '';
  return `Não foi possível conectar a ${server}. Confira o endereço e se o servidor está no ar.${hint}`;
}

/**
 * Sessions of the Android app: the user chooses the server at sign-in and gets a bearer token from
 * its `POST /api/auth/token`. Without network the last confirmed session is used, so downloaded
 * subjects stay readable offline; a 401 (expired or revoked session) signs the device out.
 */
export function createTokenAuthClient(accounts: DeviceAccounts): AuthClient {
  return {
    async session() {
      const active = accounts.active;
      if (!active) throw new ApiError(401, 'Nenhuma conta conectada neste aparelho.');
      try {
        const session = await api.session();
        await accounts.confirmSession(session);
        return session;
      } catch (err) {
        if (err instanceof NetworkError && active.session) return active.session;
        if (err instanceof ApiError && err.status === 401) await accounts.signOut();
        throw err;
      }
    },

    async signIn({ server: typedServer = '', username, password }) {
      const server = normalizeServerUrl(typedServer);
      if (!server) return { ok: false, error: 'Informe o endereço do servidor (ex.: https://estudos.exemplo.com).' };
      let res: Response;
      try {
        res = await fetch(`${server}/api/auth/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify({ username, password }),
        });
      } catch {
        return { ok: false, error: unreachableMessage(server) };
      }
      const data = (await res.json().catch(() => null)) as (Partial<TokenLogin> & { error?: string }) | null;
      if (!data) return { ok: false, error: `${server} não respondeu como um servidor do Caderno de Estudos.` };
      if (!res.ok || !data.token) return { ok: false, error: data.error || '' };
      await accounts.signIn(server, data.token);
      return { ok: true };
    },

    async signOut() {
      try {
        await api.logout();
      } catch (err) {
        // Offline: the session expires on the server by itself; the device forgets it now.
        if (!(err instanceof NetworkError)) throw err;
      } finally {
        await accounts.signOut();
      }
    },

    serverChoice: {
      lastServer: () => accounts.lastServer,
      recentAccounts: () => accounts.known,
      currentServer: () => accounts.active?.server ?? null,
    },
  };
}
