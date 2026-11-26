import type { SessionInfo } from '@ai-study/server/api-types';
import { Preferences } from '@capacitor/preferences';

const TOKEN_KEY = 'auth.token';
const SESSION_KEY = 'auth.session';

/**
 * Credentials kept on the device (Android SharedPreferences): the bearer token and the last
 * session the server confirmed, which lets the app open offline with the downloaded subjects.
 * Loaded once at startup so requests can read the token synchronously.
 */
export class DeviceCredentials {
  private constructor(
    private currentToken: string | null,
    private currentSession: SessionInfo | null,
  ) {}

  static async load(): Promise<DeviceCredentials> {
    const [token, session] = await Promise.all([
      Preferences.get({ key: TOKEN_KEY }),
      Preferences.get({ key: SESSION_KEY }),
    ]);
    return new DeviceCredentials(token.value, parseSession(session.value));
  }

  get token(): string | null {
    return this.currentToken;
  }

  /** Last session confirmed by the server (null before the first successful check). */
  get lastSession(): SessionInfo | null {
    return this.currentSession;
  }

  async saveToken(token: string): Promise<void> {
    this.currentToken = token;
    this.currentSession = null;
    await Preferences.set({ key: TOKEN_KEY, value: token });
    await Preferences.remove({ key: SESSION_KEY });
  }

  async rememberSession(session: SessionInfo): Promise<void> {
    this.currentSession = session;
    await Preferences.set({ key: SESSION_KEY, value: JSON.stringify(session) });
  }

  async clear(): Promise<void> {
    this.currentToken = null;
    this.currentSession = null;
    await Promise.all([Preferences.remove({ key: TOKEN_KEY }), Preferences.remove({ key: SESSION_KEY })]);
  }
}

function parseSession(raw: string | null): SessionInfo | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionInfo;
  } catch {
    return null;
  }
}
