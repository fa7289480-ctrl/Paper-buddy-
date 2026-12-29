import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { scanUploadedBytes } from './files.ts';

test('malware scanner receives only the uploaded Buffer view', async () => {
  let receivedBytes = Buffer.alloc(0);
  const server = createServer((request, response) => {
    assert.equal(request.headers.authorization, 'Bearer local-scanner-test-token');
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      receivedBytes = Buffer.concat(chunks);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ status: 'clean' }));
    });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test scanner did not bind to a TCP port.');

  const priorUrl = process.env['MALWARE_SCANNER_URL'];
  const priorToken = process.env['MALWARE_SCANNER_TOKEN'];
  const priorNodeEnv = process.env['NODE_ENV'];
  process.env['MALWARE_SCANNER_URL'] = `http://127.0.0.1:${address.port}/scan`;
  process.env['MALWARE_SCANNER_TOKEN'] = 'local-scanner-test-token';
  process.env['NODE_ENV'] = 'test';

  try {
    const pooledBacking = Buffer.allocUnsafe(128);
    pooledBacking.fill(0x61);
    const fileView = pooledBacking.subarray(17, 23);
    fileView.set([0, 1, 2, 253, 254, 255]);

    await scanUploadedBytes(fileView, 'sample.bin', 'application/octet-stream');
    assert.deepEqual(receivedBytes, Buffer.from([0, 1, 2, 253, 254, 255]));
  } finally {
    if (priorUrl === undefined) delete process.env['MALWARE_SCANNER_URL'];
    else process.env['MALWARE_SCANNER_URL'] = priorUrl;
    if (priorToken === undefined) delete process.env['MALWARE_SCANNER_TOKEN'];
    else process.env['MALWARE_SCANNER_TOKEN'] = priorToken;
    if (priorNodeEnv === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = priorNodeEnv;
    server.close();
    await once(server, 'close');
  }
});
