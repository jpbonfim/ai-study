import type { SessionInfo } from '@ai-study/server/api-types';
import { Preferences } from '@capacitor/preferences';
import type { RecentAccount } from '../../app/auth';

/** The account the app is signed in to: a self-hosted server and the bearer token it issued. */
export interface ActiveAccount {
  server: string;
  token: string;
  /** Last session the server confirmed; lets the app open offline. Null until the first check. */
  session: SessionInfo | null;
}

/** An account used on this device before (no credentials: only to prefill the sign-in form). */
export interface KnownAccount extends RecentAccount {
  userId: number;
  lastUsedAt: string;
}

const ACTIVE_KEY = 'account.active';
const KNOWN_KEY = 'account.known';
const LAST_SERVER_KEY = 'account.lastServer';

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Accounts kept on the device (Android SharedPreferences, excluded from backups): the active one
 * with its token, and the ones used before. Loaded once at startup so every request can read the
 * server and the token synchronously.
 */
export class DeviceAccounts {
  private constructor(
    private activeAccount: ActiveAccount | null,
    private knownAccounts: KnownAccount[],
    private lastServerUrl: string | null,
  ) {}

  static async load(): Promise<DeviceAccounts> {
    const [active, known, lastServer] = await Promise.all([
      Preferences.get({ key: ACTIVE_KEY }),
      Preferences.get({ key: KNOWN_KEY }),
      Preferences.get({ key: LAST_SERVER_KEY }),
    ]);
    return new DeviceAccounts(
      parse<ActiveAccount | null>(active.value, null),
      parse<KnownAccount[]>(known.value, []),
      lastServer.value,
    );
  }

  get active(): ActiveAccount | null {
    return this.activeAccount;
  }

  get lastServer(): string | null {
    return this.lastServerUrl;
  }

  /** Accounts used on this device, most recent first. */
  get known(): KnownAccount[] {
    return this.knownAccounts;
  }

  async signIn(server: string, token: string): Promise<void> {
    this.activeAccount = { server, token, session: null };
    this.lastServerUrl = server;
    await Promise.all([
      Preferences.set({ key: ACTIVE_KEY, value: JSON.stringify(this.activeAccount) }),
      Preferences.set({ key: LAST_SERVER_KEY, value: server }),
    ]);
  }

  /** Records the session the server confirmed for the active account. */
  async confirmSession(session: SessionInfo): Promise<void> {
    if (!this.activeAccount) return;
    this.activeAccount = { ...this.activeAccount, session };
    const { server } = this.activeAccount;
    const { id, username, displayName } = session.user;
    this.knownAccounts = [
      { server, userId: id, username, displayName, lastUsedAt: new Date().toISOString() },
      ...this.knownAccounts.filter((a) => !(a.server === server && a.userId === id)),
    ];
    await Promise.all([
      Preferences.set({ key: ACTIVE_KEY, value: JSON.stringify(this.activeAccount) }),
      Preferences.set({ key: KNOWN_KEY, value: JSON.stringify(this.knownAccounts) }),
    ]);
  }

  async signOut(): Promise<void> {
    this.activeAccount = null;
    await Preferences.remove({ key: ACTIVE_KEY });
  }
}
