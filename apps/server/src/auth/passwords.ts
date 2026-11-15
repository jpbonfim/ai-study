import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const COST = 10;

/** Asynchronous bcrypt so hashing never blocks the event loop for the whole computation. */
export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, COST);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

let decoyHash: Promise<string> | undefined;

/**
 * Spends the time of a real verifyPassword for a username that does not exist, so the response
 * time does not reveal which usernames do. The decoy hash matches no password.
 */
export async function rejectUnknownUser(password: string): Promise<false> {
  decoyHash ??= hashPassword(crypto.randomBytes(32).toString('base64url'));
  await bcrypt.compare(password, await decoyHash);
  return false;
}
