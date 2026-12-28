import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, newId } from './db.ts';
import type { SafeUser } from './types.ts';
import { toSafeUser } from './db.ts';

const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString('hex');
let warnedMissingSecret = false;

function getSessionSecret(): string {
  const envSecret = process.env['SESSION_SECRET']?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('SESSION_SECRET (minimum 16 characters) must be configured in production.');
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn('[Paper Buddy Auth] SESSION_SECRET not set; using ephemeral in-memory dev secret.');
  }
  return EPHEMERAL_FALLBACK;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createResetToken(): { rawToken: string; tokenHash: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 15).toISOString();
  return { rawToken, tokenHash, expiresAt };
}

interface TokenPayload {
  sub: string;
  email: string;
  jti: string;
  exp: number;
  iat: number;
}

export function createSessionToken(user: { id: string; email: string }): {
  token: string;
  sessionId: string;
  expiresAt: string;
} {
function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function signSessionToken(user: { id: string; email: string }): Promise<string> {
  const now = Date.now();
  const sessionId = newId('ses');
  const expiresAt = now + SESSION_TTL_MS;
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    jti: sessionId,
    iat: now,
    exp: expiresAt,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return {
    token: `${body}.${sig}`,
    sessionId,
    expiresAt: new Date(expiresAt).toISOString(),
  };
  const token = `${body}.${sig}`;
  await db.createSession({
    userId: user.id,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(payload.exp).toISOString(),
  });
  return token;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as TokenPayload;
    if (
      !payload.sub ||
      typeof payload.jti !== 'string' ||
      !payload.jti ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      return null;
    }
    if (!db.hasActiveSession(hashSessionToken(token), payload.sub, new Date(payload.exp).toISOString())) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function revokeSessionToken(token: string): Promise<void> {
  await db.revokeSessionByTokenHash(hashSessionToken(token));
}

export interface AuthRequest extends Request {
  user?: SafeUser;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const user = db.findUserById(payload.sub);
  if (!user || !db.hasActiveSession(payload.jti, user.id)) {
    res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
    return;
  }
  req.user = toSafeUser(user);
  next();
}

// Sliding window rate limiter
const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(options: { windowMs: number; max: number; keyPrefix: string }) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const identity = req.user?.id || req.ip || 'anon';
    const key = `${options.keyPrefix}:${identity}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    if (rateBuckets.size > 2000) {
      for (const [k, vals] of rateBuckets.entries()) {
        const fresh = vals.filter((t) => t > cutoff);
        if (fresh.length === 0) rateBuckets.delete(k);
        else rateBuckets.set(k, fresh);
      }
    }
    const timestamps = (rateBuckets.get(key) ?? []).filter((t) => t > cutoff);
    if (timestamps.length >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }
    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    next();
  };
}
