import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBackblazeB2Storage,
  inferB2RegionFromEndpoint,
  resolveStorage,
  signS3Request,
  validateStorageKey,
} from '../src/storage.ts';
import type { Env } from '../src/env.ts';

const TEST_CONFIG = {
  keyId: '004testkeyid0000000000001',
  applicationKey: 'K004supersecretapplicationkeyvalue',
  bucketName: 'paperbuddy-private-test',
  endpoint: 'https://s3.us-west-004.backblazeb2.com',
};

test('inferB2RegionFromEndpoint extracts region from Backblaze S3 host', () => {
  assert.equal(inferB2RegionFromEndpoint('https://s3.us-west-004.backblazeb2.com'), 'us-west-004');
  assert.equal(inferB2RegionFromEndpoint('s3.eu-central-003.backblazeb2.com'), 'eu-central-003');
});

test('signS3Request produces deterministic AWS SigV4 Authorization header', async () => {
  const signed = await signS3Request({
    method: 'PUT',
    url: 'https://s3.us-west-004.backblazeb2.com/paperbuddy-private-test/uploads/usr_1/doc.pdf',
    region: 'us-west-004',
    accessKeyId: TEST_CONFIG.keyId,
    secretAccessKey: TEST_CONFIG.applicationKey,
    headers: { 'content-type': 'application/pdf' },
    payload: new TextEncoder().encode('%PDF-1.7'),
    now: new Date('2026-12-30T09:00:00.000Z'),
  });

  assert.equal(signed.amzDate, '20261230T090000Z');
  assert.equal(signed.dateStamp, '20261230');
  const auth = signed.headers.get('authorization') || '';
  assert.match(
    auth,
    /^AWS4-HMAC-SHA256 Credential=004testkeyid0000000000001\/20261230\/us-west-004\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
  );
  assert.equal(signed.headers.get('x-amz-date'), '20261230T090000Z');
  assert.match(signed.headers.get('x-amz-content-sha256') || '', /^[0-9a-f]{64}$/);
  assert.equal(signed.headers.get('host'), 's3.us-west-004.backblazeb2.com');
  assert.ok(!auth.includes(TEST_CONFIG.applicationKey));
});

test('validateStorageKey rejects path traversal, leading slash, and NUL bytes', () => {
  assert.equal(validateStorageKey('uploads/usr_1/file.pdf'), 'uploads/usr_1/file.pdf');
  assert.throws(() => validateStorageKey('../secret.txt'));
  assert.throws(() => validateStorageKey('/absolute/key'));
  assert.throws(() => validateStorageKey('uploads/a\\b'));
  assert.throws(() => validateStorageKey('uploads/a\0b'));
});

test('createBackblazeB2Storage put, get (streaming), and delete succeed with SigV4', async () => {
  const calls: Array<{ url: string; method: string; headers: Headers; body?: ArrayBuffer }> = [];
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    calls.push({ url, method, headers, body: init?.body as ArrayBuffer | undefined });

    assert.ok(headers.get('authorization')?.startsWith('AWS4-HMAC-SHA256 '));
    assert.ok(headers.get('x-amz-date'));
    assert.ok(headers.get('x-amz-content-sha256'));

    const pathKey = new URL(url).pathname.replace(/^\/paperbuddy-private-test\//, '');
    if (method === 'PUT') {
      const bytes = new Uint8Array(init?.body as ArrayBuffer);
      store.set(pathKey, { bytes, contentType: headers.get('content-type') || undefined });
      return new Response(null, { status: 200 });
    }
    if (method === 'GET') {
      const item = store.get(pathKey);
      if (!item) return new Response(null, { status: 404 });
      const copy = new Uint8Array(item.bytes.byteLength);
      copy.set(item.bytes);
      return new Response(copy, {
        status: 200,
        headers: {
          'content-type': item.contentType || 'application/octet-stream',
          'content-length': String(item.bytes.byteLength),
        },
      });
    }
    if (method === 'DELETE') {
      store.delete(pathKey);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 405 });
  };

  const b2 = createBackblazeB2Storage(TEST_CONFIG, mockFetch);

  // PUT
  const payload = new TextEncoder().encode('Hello Backblaze B2');
  await b2.put('uploads/usr_42/note.txt', payload, {
    httpMetadata: { contentType: 'text/plain' },
  });

  // GET (verify streaming ReadableStream)
  const obj = await b2.get('uploads/usr_42/note.txt');
  assert.ok(obj);
  assert.equal(obj.httpMetadata?.contentType, 'text/plain');
  assert.equal(obj.size, payload.byteLength);
  const reader = obj.body.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  const streamedText = new TextDecoder().decode(Buffer.concat(chunks));
  assert.equal(streamedText, 'Hello Backblaze B2');

  // Missing object -> null
  assert.equal(await b2.get('uploads/usr_42/missing.txt'), null);

  // DELETE (array)
  await b2.delete(['uploads/usr_42/note.txt', 'uploads/usr_42/already-gone.txt']);
  assert.equal(await b2.get('uploads/usr_42/note.txt'), null);
});

test('createBackblazeB2Storage rejects unauthorized responses without leaking secret', async () => {
  const mockFetch: typeof fetch = async () => new Response('Forbidden', { status: 403 });
  const b2 = createBackblazeB2Storage(TEST_CONFIG, mockFetch);

  await assert.rejects(
    () => b2.put('uploads/usr_1/a.txt', 'data'),
    (err: Error) => {
      assert.match(err.message, /HTTP 403/);
      assert.ok(!err.message.includes(TEST_CONFIG.applicationKey));
      return true;
    },
  );
  await assert.rejects(
    () => b2.get('uploads/usr_1/a.txt'),
    (err: Error) => {
      assert.match(err.message, /HTTP 403/);
      assert.ok(!err.message.includes(TEST_CONFIG.applicationKey));
      return true;
    },
  );
  await assert.rejects(
    () => b2.delete('uploads/usr_1/a.txt'),
    (err: Error) => {
      assert.match(err.message, /HTTP 403/);
      assert.ok(!err.message.includes(TEST_CONFIG.applicationKey));
      return true;
    },
  );
});

test('createBackblazeB2Storage blocks traversal keys before issuing HTTP requests', async () => {
  let called = false;
  const mockFetch: typeof fetch = async () => {
    called = true;
    return new Response(null, { status: 200 });
  };
  const b2 = createBackblazeB2Storage(TEST_CONFIG, mockFetch);
  await assert.rejects(() => b2.get('../other-user/secret.pdf'), /Forbidden storage object key/);
  assert.equal(called, false);
});

test('resolveStorage selects Backblaze B2 when configured or throws when unconfigured', () => {
  const b2Env = {
    DB: {} as Env['DB'],
    STORAGE_PROVIDER: 'b2',
    B2_KEY_ID: TEST_CONFIG.keyId,
    B2_APPLICATION_KEY: TEST_CONFIG.applicationKey,
    B2_BUCKET_NAME: TEST_CONFIG.bucketName,
    B2_S3_ENDPOINT: TEST_CONFIG.endpoint,
  } satisfies Env;
  const storage = resolveStorage(b2Env);
  assert.equal(typeof storage.put, 'function');
  assert.equal(typeof storage.get, 'function');
  assert.equal(typeof storage.delete, 'function');

  assert.throws(() => resolveStorage({ DB: {} as Env['DB'] }), /No object storage is configured/);
});
