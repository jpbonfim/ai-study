import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, SUBJECT_FILES, startTestServer, type TestServer, writeArchive } from './helpers';

/** What the Android app relies on: token login, cross-origin access and the subject file index. */

const APP_ORIGIN = 'https://localhost';

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer();
  writeArchive(server.dataDir, 1, { ...SUBJECT_FILES, 'pds/resumos/materia/img/plot.svg': '<svg/>' });
});
afterEach(() => server.close());

async function tokenLogin(username = ADMIN.username, password = ADMIN.password): Promise<Response> {
  return server.request('/api/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: APP_ORIGIN },
    body: JSON.stringify({ username, password }),
  });
}

async function adminToken(): Promise<string> {
  return ((await (await tokenLogin()).json()) as { token: string }).token;
}

describe('token login', () => {
  it('returns a bearer token without setting a cookie', async () => {
    const res = await tokenLogin();
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    const body = (await res.json()) as { token: string; expiresAt: string; user: { username: string } };
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(body.user.username).toBe(ADMIN.username);

    const session = await server.request('/api/session', { headers: { authorization: `Bearer ${body.token}` } });
    expect(session.status).toBe(200);
  });

  it('refuses bad credentials and shares the rate limit with the cookie login', async () => {
    expect((await tokenLogin(ADMIN.username, 'wrong')).status).toBe(401);
    expect((await tokenLogin(ADMIN.username, 'wrong')).status).toBe(401);
    expect((await tokenLogin(ADMIN.username, 'wrong')).status).toBe(401);
    expect((await tokenLogin()).status).toBe(429);
  });

  it('ends the token session on logout', async () => {
    const token = await adminToken();
    const logout = await server.request('/api/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    });
    expect(logout.status).toBe(200);
    const session = await server.request('/api/session', { headers: { authorization: `Bearer ${token}` } });
    expect(session.status).toBe(401);
  });
});

describe('cross-origin access', () => {
  it('answers preflight requests from the app origin', async () => {
    const res = await server.request('/api/subjects', {
      method: 'OPTIONS',
      headers: {
        origin: APP_ORIGIN,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization,x-requested-with',
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN);
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('does not allow other origins', async () => {
    const res = await server.request('/api/session', { headers: { origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('can be configured or turned off', async () => {
    const custom = await startTestServer({ CORS_ALLOWED_ORIGINS: 'https://a.example, https://b.example/' });
    const off = await startTestServer({ CORS_ALLOWED_ORIGINS: '' });
    try {
      const fromB = await custom.request('/api/session', { headers: { origin: 'https://b.example' } });
      expect(fromB.headers.get('access-control-allow-origin')).toBe('https://b.example');
      const fromApp = await off.request('/api/session', { headers: { origin: APP_ORIGIN } });
      expect(fromApp.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      custom.close();
      off.close();
    }
  });
});

describe('subject file index', () => {
  it('lists every archive file with a version and the media lookup folders', async () => {
    const res = await server.request('/api/documents/1/pds/files', {
      headers: { authorization: `Bearer ${await adminToken()}` },
    });
    expect(res.status).toBe(200);
    const index = (await res.json()) as {
      searchFolders: string[];
      files: { path: string; version: string; size: number }[];
    };
    expect(index.searchFolders).toEqual(['', 'questoes', 'resumos', 'resumos/materia']);
    expect(index.files.map((f) => f.path)).toEqual([
      'materia.json',
      'questoes/fig.png',
      'questoes/q1.mdx',
      'resumos/cap-1.mdx',
      'resumos/materia/01-base.mdx',
      'resumos/materia/img/plot.svg',
    ]);
    expect(index.files.find((f) => f.path === 'questoes/fig.png')).toMatchObject({
      size: 3,
      version: expect.stringMatching(/^\d+-3$/),
    });
  });

  it('serves listed paths, documents included, through the media endpoint', async () => {
    const headers = { authorization: `Bearer ${await adminToken()}` };
    const figure = await server.request('/api/media?user=1&materia=pds&path=resumos/materia/img/plot.svg', { headers });
    expect(figure.status).toBe(200);
    expect(figure.headers.get('content-type')).toBe('image/svg+xml');
    const document = await server.request('/api/media?user=1&materia=pds&path=questoes/q1.mdx', { headers });
    expect(await document.text()).toBe(SUBJECT_FILES['pds/questoes/q1.mdx']);
  });

  it('is protected by the subject permission', async () => {
    const token = await adminToken();
    const created = await server.request('/admin/api/users', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'colega', displayName: 'Colega', password: 'colega-password', role: 'normal' }),
    });
    expect(created.status).toBe(201);
    const colleagueToken = ((await (await tokenLogin('colega', 'colega-password')).json()) as { token: string }).token;

    const anonymous = await server.request('/api/documents/1/pds/files');
    expect(anonymous.status).toBe(401);
    const forbidden = await server.request('/api/documents/1/pds/files', {
      headers: { authorization: `Bearer ${colleagueToken}` },
    });
    expect(forbidden.status).toBe(403);
    const missing = await server.request('/api/documents/1/nao-existe/files', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(missing.status).toBe(404);
  });
});
