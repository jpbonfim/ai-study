/**
 * How the app reaches the API. The website talks to its own origin with the session cookie; the
 * Android app runs on a local origin and sends a bearer token to the server the user signed in to.
 */
export interface ApiTransport {
  /** Origin of the API (`''` = same origin as the page); read per request, it can change at runtime. */
  baseUrl(): string;
  /** Credentials mode of fetch(): cookies only make sense on the same origin. */
  credentials: RequestCredentials;
  /** Adds the credentials of the current user to a request (no-op for cookie sessions). */
  authorize(headers: Headers): void;
}

const sameOriginTransport: ApiTransport = {
  baseUrl: () => '',
  credentials: 'same-origin',
  authorize: () => undefined,
};

let transport: ApiTransport = sameOriginTransport;

export function configureApiTransport(next: ApiTransport): void {
  transport = next;
}

export function currentTransport(): ApiTransport {
  return transport;
}

/** Absolute (or same-origin) URL of an API path such as `/api/session`. */
export function apiUrl(path: string): string {
  return `${transport.baseUrl().replace(/\/+$/, '')}${path}`;
}

/** The request never reached the server (offline, DNS failure, server down, CORS refusal). */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('Sem conexão com o servidor.', { cause });
  }
}

/**
 * fetch() for the app's own API calls. The `X-Requested-With` header tells the server the request
 * comes from the app, which then answers 401 without a `WWW-Authenticate` challenge: the browser
 * would otherwise show its native login dialog instead of letting the app go to /login.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  transport.authorize(headers);
  try {
    return await fetch(apiUrl(path), { credentials: transport.credentials, ...init, headers });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new NetworkError(err);
  }
}
