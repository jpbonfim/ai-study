import { eq, lt } from 'drizzle-orm';
import type { AppDatabase } from '../db/client';
import { loginAttempts } from '../db/schema';

export type RateLimitDecision =
  | { allowed: true; remainingAttempts: number }
  | { allowed: false; remainingAttempts: 0; retryAfterSeconds: number };

/**
 * Login throttling per client key (IP), persisted in SQLite so a restart does not reset it. After
 * `maxAttempts` failures inside the window the key is blocked for a window; a success clears it.
 */
export class LoginRateLimiter {
  constructor(
    private readonly db: AppDatabase,
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  check(key: string): RateLimitDecision {
    const record = this.find(key);
    if (!record) return { allowed: true, remainingAttempts: this.maxAttempts };

    const now = this.now();
    if (record.blockedUntil && record.blockedUntil > now) {
      return { allowed: false, remainingAttempts: 0, retryAfterSeconds: Math.ceil((record.blockedUntil - now) / 1000) };
    }
    if (now - record.firstFailureAt > this.windowMs) {
      this.clear(key);
      return { allowed: true, remainingAttempts: this.maxAttempts };
    }
    if (record.failures >= this.maxAttempts) {
      const blockedUntil = record.firstFailureAt + this.windowMs;
      this.db.update(loginAttempts).set({ blockedUntil }).where(eq(loginAttempts.clientKey, key)).run();
      return { allowed: false, remainingAttempts: 0, retryAfterSeconds: Math.ceil((blockedUntil - now) / 1000) };
    }
    return { allowed: true, remainingAttempts: this.maxAttempts - record.failures };
  }

  recordFailure(key: string): void {
    const now = this.now();
    const record = this.find(key);
    if (!record || now - record.firstFailureAt > this.windowMs) {
      this.db
        .insert(loginAttempts)
        .values({ clientKey: key, failures: 1, firstFailureAt: now, blockedUntil: null })
        .onConflictDoUpdate({
          target: loginAttempts.clientKey,
          set: { failures: 1, firstFailureAt: now, blockedUntil: null },
        })
        .run();
      return;
    }
    const failures = record.failures + 1;
    const blockedUntil = failures >= this.maxAttempts ? now + this.windowMs : record.blockedUntil;
    this.db.update(loginAttempts).set({ failures, blockedUntil }).where(eq(loginAttempts.clientKey, key)).run();
  }

  recordSuccess(key: string): void {
    this.clear(key);
  }

  /** Removes keys whose window and block are over; returns how many were removed. */
  purgeExpired(): number {
    const now = this.now();
    const stale = this.db
      .select({ key: loginAttempts.clientKey, blockedUntil: loginAttempts.blockedUntil })
      .from(loginAttempts)
      .where(lt(loginAttempts.firstFailureAt, now - this.windowMs))
      .all()
      .filter((row) => !row.blockedUntil || row.blockedUntil <= now);
    for (const row of stale) this.clear(row.key);
    return stale.length;
  }

  private find(key: string) {
    return this.db.select().from(loginAttempts).where(eq(loginAttempts.clientKey, key)).get();
  }

  private clear(key: string): void {
    this.db.delete(loginAttempts).where(eq(loginAttempts.clientKey, key)).run();
  }
}
