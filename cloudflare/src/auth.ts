import { scrypt } from '@noble/hashes/scrypt.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import type { D1Database, SafeUser } from './env.ts';

// Exact Node.js crypto.scryptSync(password, saltUtf8, 64) default parameters!
// Original Paper Buddy stores: `scrypt:<saltHexString>:<derived64ByteHex>`
// Note: Node passed the UTF-8 string bytes of `saltHexString` as the scrypt salt.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_DKLEN = 64;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const RESET_TTL_MS = 1000 * 60 * 15; // 15 minutes

const encoder = new TextEncoder();

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function randomBytesHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export function randomBase64Url(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  let binary = '';
  for (let i = 0; i < buf.length; i++) binary += String.fromCharCode(buf[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytesHex(10)}`;
}

/**
 * Generates a password hash 100% compatible with BOTH Node.js crypto.scryptSync
 * and Cloudflare Workers (@noble/hashes/scrypt).
 */
export function hashPassword(password: string): string {
  const saltHexString = randomBytesHex(16);
  const derived = scrypt(encoder.encode(password.normalize('NFKC')), encoder.encode(saltHexString), {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    dkLen: SCRYPT_DKLEN,
  });
  return `scrypt:${saltHexString}:${bytesToHex(derived)}`;
}

/**
 * Verifies original Node.js `crypto.scryptSync(password, salt, 64)` hashes byte-for-byte
 * directly inside Cloudflare Workers without weakening security or resetting accounts.
 */
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHexString, expectedHex] = parts;
  if (!saltHexString || !/^[0-9a-f]+$/i.test(expectedHex) || expectedHex.length !== SCRYPT_DKLEN * 2) {
    return false;
  }
  const derived = scrypt(encoder.encode(password.normalize('NFKC')), encoder.encode(saltHexString), {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    dkLen: SCRYPT_DKLEN,
  });
  // Also fallback check without NFKC only if original password contained non-normalized chars
  const expected = hexToBytes(expectedHex);
  if (timingSafeEqualBytes(derived, expected)) return true;
  if (password.normalize('NFKC') !== password) {
    const rawDerived = scrypt(encoder.encode(password), encoder.encode(saltHexString), {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      dkLen: SCRYPT_DKLEN,
    });
    return timingSafeEqualBytes(rawDerived, expected);
  }
  return false;
}

export async function createSession(
  db: D1Database,
  userId: string,
  userAgent?: string,
): Promise<{ token: string; sessionId: string; expiresAt: string }> {
  const rawToken = `pbs_${randomBase64Url(32)}`;
  const tokenHash = await sha256Hex(rawToken);
  const sessionId = newId('ses');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, user_agent, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(sessionId, userId, tokenHash, (userAgent || '').slice(0, 200), expiresAt, now.toISOString())
    .run();

  return { token: rawToken, sessionId, expiresAt };
}

export async function verifySession(
  db: D1Database,
  rawToken: string,
): Promise<{ sessionId: string; user: SafeUser } | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date().toISOString();
  const row = await db
    .prepare(
      `SELECT s.id AS session_id, u.id, u.name, u.email, u.avatar_url, u.role, u.created_at, u.updated_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
    )
    .bind(tokenHash, now)
    .first<{
      session_id: string;
      id: string;
      name: string;
      email: string;
      avatar_url: string | null;
      role: 'user' | 'admin';
      created_at: string;
      updated_at: string;
    }>();

  if (!row) return null;
  return {
    sessionId: row.session_id,
    user: {
      id: row.id,
      name: row.name,
      email: row.email,
      avatarUrl: row.avatar_url ?? undefined,
      role: row.role,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  };
}

export async function revokeSessionByToken(db: D1Database, rawToken: string): Promise<void> {
  const tokenHash = await sha256Hex(rawToken);
  await db
    .prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`)
    .bind(new Date().toISOString(), tokenHash)
    .run();
}

export async function revokeAllUserSessions(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`)
    .bind(new Date().toISOString(), userId)
    .run();
}

export async function createPasswordReset(
  db: D1Database,
  userId: string,
): Promise<{ rawToken: string; expiresAt: string }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + RESET_TTL_MS).toISOString();
  const rawToken = randomBase64Url(24);
  const tokenHash = await sha256Hex(rawToken);
  const id = newId('rst');

  // Invalidate any prior unused reset tokens for this user
  await db.batch([
    db.prepare(`UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL`).bind(nowIso, userId),
    db
      .prepare(
        `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(id, userId, tokenHash, expiresAt, nowIso),
  ]);

  return { rawToken, expiresAt };
}

export async function consumePasswordReset(
  db: D1Database,
  rawToken: string,
  newPasswordHash: string,
): Promise<boolean> {
  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();
  // The token eligibility check and password change run together in D1's transaction.
  const results = await db.batch<{ meta?: { changes?: number } }>([
    db
      .prepare(
        `UPDATE users
         SET password_hash = ?, requires_password_reset = 0, updated_at = ?
         WHERE id = (
           SELECT user_id FROM password_resets
           WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
         )`,
      )
      .bind(newPasswordHash, nowIso, tokenHash, nowIso),
    db
      .prepare(
        `UPDATE password_resets SET used_at = ?
         WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`,
      )
      .bind(nowIso, tokenHash, nowIso),
    db.prepare(
      `UPDATE sessions SET revoked_at = ?
       WHERE user_id = (
         SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at = ?
       ) AND revoked_at IS NULL`,
    ).bind(nowIso, tokenHash, nowIso),
  ]);
  return (results[0]?.meta?.changes ?? 0) > 0;
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return token || null;
  }
  return null;
}

export function isRateLimitedMemory(
  buckets: Map<string, number[]>,
  key: string,
  max: number,
  windowMs: number,
): number | null {
  const now = Date.now();
  const cutoff = now - windowMs;
  if (buckets.size > 2000) {
    for (const [k, vals] of buckets.entries()) {
      const fresh = vals.filter((t) => t > cutoff);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }
  const current = (buckets.get(key) ?? []).filter((t) => t > cutoff);
  if (current.length >= max) {
    return Math.max(1, Math.ceil((current[0] + windowMs - now) / 1000));
  }
  current.push(now);
  buckets.set(key, current);
  return null;
}
