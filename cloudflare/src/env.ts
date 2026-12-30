export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
  exec(query: string): Promise<unknown>;
}

export interface R2ObjectBody {
  key: string;
  size: number;
  httpMetadata?: { contentType?: string };
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  body: ReadableStream;
}

export interface ObjectStorage {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string | ReadableStream,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string | string[]): Promise<void>;
}

/** Backwards-compatible alias for Cloudflare R2 bindings. */
export type R2Bucket = ObjectStorage;

export interface WorkersAI {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface Fetcher {
  fetch(request: Request | string): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  STORAGE?: ObjectStorage;
  STORAGE_PROVIDER?: string;
  B2_KEY_ID?: string;
  B2_APPLICATION_KEY?: string;
  B2_BUCKET_NAME?: string;
  B2_S3_ENDPOINT?: string;
  B2_REGION?: string;
  AI?: WorkersAI;
  ASSETS?: Fetcher;
  DEFAULT_TEXT_MODEL?: string;
  DEFAULT_IMAGE_MODEL?: string;
  ALLOWED_ORIGINS?: string;
  APP_ENV?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  SESSION_SECRET?: string;
  MALWARE_SCANNER?: Fetcher;
  MALWARE_SCANNER_TOKEN?: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: 'user' | 'admin';
  createdAt: string;
  updatedAt: string;
}
