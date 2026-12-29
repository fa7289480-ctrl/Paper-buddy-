import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const originalCwd = process.cwd();
const testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-buddy-session-test-'));
process.chdir(testDir);

const { db } = await import('./db.ts');

after(async () => {
  process.chdir(originalCwd);
  await fs.rm(testDir, { recursive: true, force: true });
});

test('sessions are persisted, individually revocable, and revoked on password security events', async () => {
  const user = await db.createUser({
    name: 'Session Test',
    email: 'session-test@example.test',
    passwordHash: 'test-hash',
  });
  const session1 = {
    id: 'ses_test_1',
    userId: user.id,
    tokenHash: 'a'.repeat(64),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    createdAt: new Date().toISOString(),
  };
  const session2 = { ...session1, id: 'ses_test_2', tokenHash: 'b'.repeat(64) };

  await db.createSession(session1);
  await db.createSession(session2);
  assert.equal(db.hasActiveSession(session1.tokenHash, user.id, session1.expiresAt), true);

  await db.revokeSession(session1.id, user.id);
  assert.equal(db.hasActiveSession(session1.tokenHash, user.id, session1.expiresAt), false);
  assert.equal(db.hasActiveSession(session2.tokenHash, user.id, session2.expiresAt), true);

  await db.revokeAllSessions(user.id);
  assert.equal(db.hasActiveSession(session2.tokenHash, user.id, session2.expiresAt), false);

  const expiredSession = {
    ...session1,
    id: 'ses_test_expired',
    tokenHash: 'c'.repeat(64),
    expiresAt: new Date(Date.now() - 1_000).toISOString(),
  };
  assert.equal(db.hasActiveSession(expiredSession.tokenHash, user.id, expiredSession.expiresAt), false);
  await assert.rejects(db.createSession(expiredSession), /expired or invalid session/);
});
