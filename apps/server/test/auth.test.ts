import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRateLimiter } from '../src/auth/rate-limiter';
import { type DatabaseHandle, openDatabase } from '../src/db/client';
import { ADMIN, login, startTestServer } from './helpers';

describe('session tokens', () => {
  it('stores only a hash of the token, so the database cannot be used to sign in', async () => {
    const server = await startTestServer();
    try {
      const cookie = await login(server, ADMIN.username, ADMIN.password);
      const token = cookie.split('=')[1];
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes, base64url

      const database = openDatabase(path.join(server.dataDir, 'study.db'));
      const ids = (database.sqlite.prepare('SELECT id FROM sessions').all() as { id: string }[]).map((r) => r.id);
      database.close();
      expect(ids).toHaveLength(1);
      expect(ids[0]).toMatch(/^[0-9a-f]{64}$/);
      expect(ids[0]).not.toBe(token);

      // The stored value itself is not accepted as a token.
      const forged = await server.request('/api/session', { headers: { cookie: `session_id=${ids[0]}` } });
      expect(forged.status).toBe(401);
      expect((await server.request('/api/session', { headers: { cookie } })).status).toBe(200);
    } finally {
      server.close();
    }
  });
});

describe('login rate limit', () => {
  let dir: string;
  let database: DatabaseHandle;
  let clock: number;
  const WINDOW_MS = 15 * 60 * 1000;
  const limiter = () => new LoginRateLimiter(database.db, 3, WINDOW_MS, () => clock);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-study-limiter-'));
    database = openDatabase(path.join(dir, 'study.db'));
    clock = 1_000_000;
  });
  afterEach(() => {
    database.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps a block across restarts (a new limiter on the same database)', () => {
    const before = limiter();
    for (let i = 0; i < 3; i++) before.recordFailure('203.0.113.7');
    expect(before.check('203.0.113.7').allowed).toBe(false);

    const afterRestart = limiter();
    expect(afterRestart.check('203.0.113.7')).toMatchObject({ allowed: false, retryAfterSeconds: 900 });
    expect(afterRestart.check('198.51.100.1').allowed).toBe(true);
  });

  it('lifts the block after the window and clears it on success', () => {
    const subject = limiter();
    for (let i = 0; i < 3; i++) subject.recordFailure('a');
    clock += WINDOW_MS + 1;
    expect(subject.check('a')).toEqual({ allowed: true, remainingAttempts: 3 });

    subject.recordFailure('b');
    expect(subject.check('b')).toEqual({ allowed: true, remainingAttempts: 2 });
    subject.recordSuccess('b');
    expect(subject.check('b')).toEqual({ allowed: true, remainingAttempts: 3 });
  });

  it('purges only keys whose window and block are over', () => {
    const subject = limiter();
    subject.recordFailure('old');
    clock += WINDOW_MS / 2;
    for (let i = 0; i < 3; i++) subject.recordFailure('blocked');
    clock += WINDOW_MS / 2 + 1;
    expect(subject.purgeExpired()).toBe(1);
    expect(subject.check('blocked').allowed).toBe(false);
  });
});

describe('unknown usernames', () => {
  it('cost a bcrypt comparison like a wrong password, so timing does not reveal them', async () => {
    const server = await startTestServer();
    const compare = vi.spyOn(bcrypt, 'compare');
    try {
      await server.services.users.authenticate('ninguem', 'qualquer-senha');
      await server.services.users.authenticate(ADMIN.username, 'senha-errada');
      expect(compare).toHaveBeenCalledTimes(2);
    } finally {
      compare.mockRestore();
      server.close();
    }
  });
});
