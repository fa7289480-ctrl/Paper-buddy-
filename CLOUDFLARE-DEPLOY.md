# Paper Buddy — Cloudflare Workers Deploy

## Root cause of the previous failure

Cloudflare Git integration auto-detected the **Hono** framework from `package.json` and tried to apply the Hono framework preset. Paper Buddy is **not** a stock Hono starter:

- Vite builds the React SPA into `dist/`
- A Hono Worker (`cloudflare/src/index.ts`) serves `/api/*` and falls back to the `ASSETS` binding for the SPA
- D1, R2, and Workers AI bindings are declared in **wrangler.toml**

That hybrid layout **cannot** be auto-configured by the Hono preset, which produced:

`The detected framework ("Hono") cannot be automatically configured.`

The Vite build can succeed while deploy still fails for this reason.

## Correct architecture (do not change)

| Piece | Role |
|-------|------|
| `bun run build` / `npm run build` | Vite → `dist/` |
| Root `wrangler.toml` | Worker name, entry, assets, D1, R2, AI |
| `cloudflare/src/index.ts` | Hono app (`export default app`) |
| `[assets]` | `directory = "dist"`, SPA fallback |
| Secrets | `wrangler secret put RESEND_API_KEY` only |

## Cloudflare dashboard settings (Git-connected Worker)

In **Workers & Pages → your Worker → Settings → Build**:

| Setting | Value |
|---------|--------|
| Framework preset | **None** (do **not** select Hono) |
| Build command | `bun install --frozen-lockfile && bun run build && bun run cf:check:staging` |
| Deploy command | `bun run deploy:staging` |
| Root directory | `/` (repository root) |
| Wrangler config | `wrangler.toml` (repo root; created by this fix) |
| Worker name | `paper-buddy` (matches `name` in `wrangler.toml`) |

If the build image has no Bun, `npm ci --ignore-scripts && npm run build && npm run cf:check:staging` is equivalent.

The deploy scripts run the matching environment preflight first and refuse placeholder D1/R2 resources or invalid CORS origins. Do not configure a bare `wrangler deploy` command in Git integration.

`bun install --frozen-lockfile` reports blocked lifecycle scripts for `@google/genai`, `protobufjs`, and `core-js`. Their blocked scripts are respectively a no-op, a compatibility-version warning, and an optional donation banner; none generates runtime files or is required for build, tests, or Workers deployment. Do not approve lifecycle scripts unless that package behavior changes and is reviewed.

Do not configure `ADMIN_EMAILS`; administrator authorization is based only on the persisted D1 user role. Public signup always creates a regular user. Provision an administrator role through a trusted operator after independently verifying the account owner; the deployment preflight rejects an `ADMIN_EMAILS` variable.

## Current resource status

| Environment | D1 (`DB`) | Object Storage | `ALLOWED_ORIGINS` | `EMAIL_FROM` |
|-------------|-----------|----------------|-------------------|--------------|
| Default (`local`) | `paperbuddy-db-local` — **provisioned** (`af3875d2-114d-414a-9647-5fd13bd11661`, APAC) | **Backblaze B2** (`STORAGE_PROVIDER = "b2"`, credentials via Worker secrets; fake R2 binding removed) | Empty | Empty |
| `staging` | `paperbuddy-db-staging` — **placeholder** (`00000000-0000-4000-8000-000000000002`) | `paperbuddy-storage-staging-placeholder` — **placeholder** (R2 or set `STORAGE_PROVIDER = "b2"`) | Empty | Empty |
| `production` | `paperbuddy-db-production` — **placeholder** (`00000000-0000-4000-8000-000000000003`) | `paperbuddy-storage-production-placeholder` — **placeholder** (R2 or set `STORAGE_PROVIDER = "b2"`) | Empty | Empty |

### Backblaze B2 setup (no payment card required for private buckets)

Create a **private** Backblaze B2 bucket and a restricted Application Key (read/write/delete on that bucket only), then store the credentials as Cloudflare Worker secrets:

```bash
npx wrangler secret put B2_KEY_ID
npx wrangler secret put B2_APPLICATION_KEY
npx wrangler secret put B2_BUCKET_NAME
npx wrangler secret put B2_S3_ENDPOINT
# Optional if endpoint is not s3.<region>.backblazeb2.com:
npx wrangler secret put B2_REGION
```

Apply D1 migrations to the provisioned local database once ready:

```bash
npx wrangler d1 migrations apply paperbuddy-db-local --remote
```

## One-time resource setup (staging)

Before creating R2 buckets, enable **R2** in the Cloudflare Dashboard (otherwise `wrangler r2 bucket create` fails with error `10042`).

```bash
npx wrangler login
npx wrangler d1 create paperbuddy-db-staging
npx wrangler r2 bucket create paperbuddy-storage-staging
```

Paste the real `database_id` and set `bucket_name = "paperbuddy-storage-staging"` under `[env.staging]` in **root** `wrangler.toml`.

```bash
npx wrangler secret put RESEND_API_KEY --env staging
# Edit ALLOWED_ORIGINS and EMAIL_FROM in wrangler.toml [env.staging.vars]
npx wrangler d1 migrations apply paperbuddy-db-staging --remote --env staging
bun run build
npx wrangler deploy --env staging
```

## Local verification (no production deploy)

```bash
bun install --frozen-lockfile   # or: npm install --legacy-peer-deps
bun run lint                    # or: npm run lint
bun run build
bun run cf:test
bun run cf:check
bun run cf:dry-run              # bundles worker; still needs real IDs for a live deploy
```

## Production

Do **not** deploy production until staging smoke tests pass and you explicitly approve.
Replace production placeholders in `wrangler.toml`, then run `bun run cf:check:production`. Deploy only after explicit approval:

```bash
bun run deploy:production
```

## What this fix does not do

- It does not create D1/R2 resources in your Cloudflare account
- It does not put real secrets in the repo
- It does not deploy to production
