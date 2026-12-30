import type { Env, ObjectStorage, R2ObjectBody } from './env.ts';

export interface BackblazeB2Config {
  keyId: string;
  applicationKey: string;
  bucketName: string;
  endpoint: string;
  region?: string;
}

export interface SignedS3Request {
  url: string;
  headers: Headers;
  amzDate: string;
  dateStamp: string;
  payloadHash: string;
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
}

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return toHex(digest);
}

async function hmacSha256(key: Uint8Array | ArrayBuffer | string, message: string): Promise<ArrayBuffer> {
  const rawKey = typeof key === 'string' ? encoder.encode(key) : key;
  const keyBytes = rawKey instanceof Uint8Array ? rawKey : new Uint8Array(rawKey);
  const keyCopy = new Uint8Array(keyBytes.byteLength);
  keyCopy.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const msgCopy = encoder.encode(message);
  return crypto.subtle.sign('HMAC', cryptoKey, msgCopy);
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeS3Path(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function validateStorageKey(key: string): string {
  if (!key || typeof key !== 'string') {
    throw new Error('Invalid storage key.');
  }
  if (key.startsWith('/') || key.includes('\\') || key.includes('\0') || key.includes('..')) {
    throw new Error('Forbidden storage object key.');
  }
  return key;
}

export function inferB2RegionFromEndpoint(endpoint: string): string {
  const parsed = new URL(endpoint.startsWith('http') ? endpoint : `https://${endpoint}`);
  const match = parsed.hostname.match(/^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i);
  if (match) return match[1].toLowerCase();
  return 'us-east-005';
}

function normalizeEndpoint(endpoint: string): URL {
  const raw = endpoint.trim().replace(/\/+$/, '');
  const withScheme = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid Backblaze B2 endpoint protocol.');
  }
  return parsed;
}

export async function signS3Request(params: {
  method: string;
  url: string;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  headers?: Record<string, string>;
  payload?: Uint8Array | string;
  payloadHash?: string;
  now?: Date;
}): Promise<SignedS3Request> {
  const service = params.service ?? 's3';
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const parsedUrl = new URL(params.url);

  const payloadHash =
    params.payloadHash ??
    (params.payload !== undefined ? await sha256Hex(params.payload) : await sha256Hex(''));

  const headers = new Headers();
  if (params.headers) {
    for (const [k, v] of Object.entries(params.headers)) {
      if (v !== undefined && v !== '') headers.set(k.toLowerCase(), v.trim());
    }
  }
  headers.set('host', parsedUrl.host);
  headers.set('x-amz-content-sha256', payloadHash);
  headers.set('x-amz-date', amzDate);

  const sortedHeaderNames = [...headers.keys()].sort();
  const canonicalHeaders = sortedHeaderNames
    .map((name) => `${name}:${(headers.get(name) ?? '').replace(/\s+/g, ' ').trim()}\n`)
    .join('');
  const signedHeaders = sortedHeaderNames.join(';');

  const canonicalQuery = [...parsedUrl.searchParams.entries()]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak === bk ? av.localeCompare(bv) : ak.localeCompare(bk)))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const canonicalRequest = [
    params.method.toUpperCase(),
    parsedUrl.pathname || '/',
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, params.region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  headers.set('authorization', authorization);

  return {
    url: parsedUrl.toString(),
    headers,
    amzDate,
    dateStamp,
    payloadHash,
    canonicalRequest,
    stringToSign,
    signature,
  };
}

async function normalizePutBody(
  value: ArrayBuffer | Uint8Array | string | ReadableStream,
): Promise<Uint8Array> {
  if (typeof value === 'string') return encoder.encode(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  const reader = value.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    if (chunk) {
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

function buildObjectUrl(endpoint: URL, bucketName: string, key: string): string {
  const safeKey = validateStorageKey(key);
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  const encodedBucket = encodeRfc3986(bucketName);
  const encodedKey = encodeS3Path(safeKey);
  return `${endpoint.origin}${basePath}/${encodedBucket}/${encodedKey}`;
}

export function createBackblazeB2Storage(
  config: BackblazeB2Config,
  fetchImpl: typeof fetch = fetch,
): ObjectStorage {
  if (!config.keyId?.trim() || !config.applicationKey?.trim()) {
    throw new Error('Backblaze B2 credentials are missing.');
  }
  if (!config.bucketName?.trim()) {
    throw new Error('Backblaze B2 bucket name is missing.');
  }
  if (!config.endpoint?.trim()) {
    throw new Error('Backblaze B2 S3 endpoint is missing.');
  }

  const endpoint = normalizeEndpoint(config.endpoint);
  const region = config.region?.trim() || inferB2RegionFromEndpoint(endpoint.toString());
  const bucketName = config.bucketName.trim();
  const keyId = config.keyId.trim();
  const applicationKey = config.applicationKey.trim();

  async function deleteSingle(key: string): Promise<void> {
    const url = buildObjectUrl(endpoint, bucketName, key);
    const signed = await signS3Request({
      method: 'DELETE',
      url,
      region,
      accessKeyId: keyId,
      secretAccessKey: applicationKey,
    });
    const res = await fetchImpl(signed.url, {
      method: 'DELETE',
      headers: signed.headers,
    });
    if (res.status === 404 || res.status === 204 || res.ok) return;
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Storage authentication failed (HTTP ${res.status}).`);
    }
    throw new Error(`Storage delete failed (HTTP ${res.status}).`);
  }

  return {
    async put(key, value, options) {
      const url = buildObjectUrl(endpoint, bucketName, key);
      const bodyBytes = await normalizePutBody(value);
      const extraHeaders: Record<string, string> = {};
      if (options?.httpMetadata?.contentType) {
        extraHeaders['content-type'] = options.httpMetadata.contentType;
      }
      if (options?.httpMetadata?.cacheControl) {
        extraHeaders['cache-control'] = options.httpMetadata.cacheControl;
      }

      const signed = await signS3Request({
        method: 'PUT',
        url,
        region,
        accessKeyId: keyId,
        secretAccessKey: applicationKey,
        headers: extraHeaders,
        payload: bodyBytes,
      });

      const bodyCopy = new Uint8Array(bodyBytes.byteLength);
      bodyCopy.set(bodyBytes);
      const res = await fetchImpl(signed.url, {
        method: 'PUT',
        headers: signed.headers,
        body: bodyCopy.buffer,
      });
      if (res.status === 401 || res.status === 403) {
        throw new Error(`Storage authentication failed (HTTP ${res.status}).`);
      }
      if (!res.ok) {
        throw new Error(`Storage upload failed (HTTP ${res.status}).`);
      }
      return { key };
    },

    async get(key): Promise<R2ObjectBody | null> {
      const url = buildObjectUrl(endpoint, bucketName, key);
      const signed = await signS3Request({
        method: 'GET',
        url,
        region,
        accessKeyId: keyId,
        secretAccessKey: applicationKey,
      });
      const res = await fetchImpl(signed.url, {
        method: 'GET',
        headers: signed.headers,
      });
      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) {
        throw new Error(`Storage authentication failed (HTTP ${res.status}).`);
      }
      if (!res.ok) {
        throw new Error(`Storage download failed (HTTP ${res.status}).`);
      }

      const contentType = res.headers.get('content-type') || undefined;
      const contentLength = Number(res.headers.get('content-length') || 0);
      const stream =
        res.body ??
        new ReadableStream({
          async start(controller) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            controller.enqueue(bytes);
            controller.close();
          },
        });

      return {
        key,
        size: Number.isFinite(contentLength) ? contentLength : 0,
        httpMetadata: contentType ? { contentType } : undefined,
        arrayBuffer: () => res.arrayBuffer(),
        text: () => res.text(),
        body: stream,
      };
    },

    async delete(keyOrKeys) {
      const keys = Array.isArray(keyOrKeys) ? keyOrKeys : [keyOrKeys];
      for (const k of keys) {
        await deleteSingle(k);
      }
    },
  };
}

export function isBackblazeB2Configured(env: Env): boolean {
  return Boolean(
    env.B2_KEY_ID?.trim() &&
      env.B2_APPLICATION_KEY?.trim() &&
      env.B2_BUCKET_NAME?.trim() &&
      env.B2_S3_ENDPOINT?.trim(),
  );
}

export function resolveStorage(env: Env): ObjectStorage {
  const provider = (env.STORAGE_PROVIDER || '').trim().toLowerCase();
  if (provider === 'b2' || (!env.STORAGE && isBackblazeB2Configured(env))) {
    if (!isBackblazeB2Configured(env)) {
      throw new Error(
        'Backblaze B2 storage is selected, but B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET_NAME, or B2_S3_ENDPOINT is missing.',
      );
    }
    return createBackblazeB2Storage({
      keyId: env.B2_KEY_ID!,
      applicationKey: env.B2_APPLICATION_KEY!,
      bucketName: env.B2_BUCKET_NAME!,
      endpoint: env.B2_S3_ENDPOINT!,
      region: env.B2_REGION,
    });
  }
  if (env.STORAGE) {
    return env.STORAGE;
  }
  throw new Error(
    'No object storage is configured. Set Backblaze B2 secrets (B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET_NAME, B2_S3_ENDPOINT) or bind an R2 bucket as STORAGE.',
  );
}
