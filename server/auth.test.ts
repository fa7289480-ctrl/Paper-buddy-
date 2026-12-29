import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('Express logout and password reset revoke persisted sessions', async () => {
  const previousDirectory = process.cwd();
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-buddy-auth-'));
  process.chdir(temporaryDirectory);

  try {
    const dataDirectory = path.join(temporaryDirectory, 'data');
    fs.mkdirSync(dataDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(dataDirectory, 'paperbuddy-db.json'),
      JSON.stringify({
        users: [],
        settings: [],
        conversations: [],
        messages: [],
        files: [],
        generatedImages: [],
        usageRecords: [],
        passwordResets: [],
      }),
    );
    const [{ db }, { createResetToken, hashPassword, hashResetToken, revokeSessionToken, signSessionToken, verifySessionToken }] =
      await Promise.all([import('./db.ts'), import('./auth.ts')]);
    const user = await db.createUser({
      name: 'Session Test',
      email: 'session-test@example.invalid',
      passwordHash: hashPassword('session-test-password'),
    });

    const logoutToken = await signSessionToken(user);
    assert.ok(verifySessionToken(logoutToken.token));
    await revokeSessionToken(logoutToken.token);
    assert.equal(verifySessionToken(logoutToken.token), null);

    const resetTokens = [await signSessionToken(user), await signSessionToken(user)];
    const reset = createResetToken();
    await db.createPasswordReset(user.id, hashResetToken(reset.rawToken), reset.expiresAt);
    assert.equal(
      await db.consumePasswordResetToken(hashResetToken(reset.rawToken), hashPassword('replacement-password')),
      true,
    );
    assert.equal(
      await db.consumePasswordResetToken(hashResetToken(reset.rawToken), hashPassword('another-password')),
      false,
    );
    assert.deepEqual(resetTokens.map((session) => verifySessionToken(session.token)), [null, null]);

    const persisted = JSON.parse(
      fs.readFileSync(path.join(temporaryDirectory, 'data', 'paperbuddy-db.json'), 'utf-8'),
    ) as { sessions: Array<{ tokenHash: string; revokedAt?: string }> };
    assert.equal(persisted.sessions.length, 3);
    assert.ok(persisted.sessions.every((session) => session.revokedAt));
    assert.ok(
      persisted.sessions.some(
        (session) =>
          session.tokenHash === crypto.createHash('sha256').update(logoutToken.token).digest('hex') &&
          session.revokedAt,
      ),
    );
  } finally {
    process.chdir(previousDirectory);
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
