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
| Build command | `bun install --frozen-lockfile && bun run build` |
| Deploy command | `npx wrangler deploy` |
| Root directory | `/` (repository root) |
| Wrangler config | `wrangler.toml` (repo root; created by this fix) |
| Worker name | `paper-buddy` (matches `name` in `wrangler.toml`) |

Optional: use `npm ci` / `npm run build` if the build image has no Bun.

## One-time resource setup (staging)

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
Replace production placeholders in `wrangler.toml`, then:

```bash
npx wrangler deploy --env production
```

## What this fix does not do

- It does not create D1/R2 resources in your Cloudflare account
- It does not put real secrets in the repo
- It does not deploy to production
