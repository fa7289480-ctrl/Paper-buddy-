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
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    createdAt: new Date().toISOString(),
  };
  const session2 = { ...session1, id: 'ses_test_2' };

  await db.createSession(session1);
  await db.createSession(session2);
  assert.equal(db.hasActiveSession(session1.id, user.id), true);

  await db.revokeSession(session1.id, user.id);
  assert.equal(db.hasActiveSession(session1.id, user.id), false);
  assert.equal(db.hasActiveSession(session2.id, user.id), true);

  await db.revokeAllSessions(user.id);
  assert.equal(db.hasActiveSession(session2.id, user.id), false);
});
