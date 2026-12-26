# Paper Buddy — Cloudflare Deployment Guide

This guide walks through deploying the Paper Buddy Cloudflare Workers migration candidate (`cloudflare/`) to **staging first**, verifying every integration, and promoting to production only after sign-off.

> **Important**: No Cloudflare resources have been created, modified, or deployed from this build environment. Replace all `<...>` placeholders with real values inside your own Cloudflare account. Never commit secrets to Git.

---

## 1. Prerequisites
- Cloudflare account with **Workers**, **D1**, **R2**, and **Workers AI** enabled.
- Node.js 20+ and `npm` installed locally.
- Wrangler CLI (`npx wrangler` — **note**: `wrangler` was not preinstalled in the build container, so `npx esbuild` was used for local bundle validation instead of `wrangler deploy --dry-run`).
- Optional: Verified sending domain in [Resend](https://resend.com) for password-reset emails.

---

## 2. Environment Variables & Secrets Reference

| Name | Type | Default in `wrangler.toml` | Purpose |
|---|---|---|---|
| `DEFAULT_TEXT_MODEL` | `[vars]` | `@cf/zai-org/glm-4.7-flash` | Default Workers AI model for chat, paper generation, and KB question generation |
| `DEFAULT_IMAGE_MODEL` | `[vars]` | `@cf/black-forest-labs/flux-1-schnell` | Workers AI model for Image Studio |
| `ALLOWED_ORIGINS` | `[vars]` | `""` | Comma-separated exact HTTPS origins permitted by CORS (e.g. `https://staging.paperbuddy.example`) |
| `ADMIN_EMAILS` | `[vars]` | `""` | Comma-separated administrator emails allowed to mutate PCTB Knowledge Base endpoints |
| `EMAIL_FROM` | `[vars]` | `""` | Verified Resend sender address (e.g. `Paper Buddy <no-reply@paperbuddy.example>`) |
| `APP_ENV` | `[vars]` | `"staging"` | Environment label exposed via `/api/health` |
| `RESEND_API_KEY` | **Secret** | *(unset)* | API key for transactional password-reset emails (`wrangler secret put RESEND_API_KEY`) |
| `SESSION_SECRET` | **Secret** | *(optional)* | Optional legacy/auxiliary secret slot; active sessions use random 256-bit D1 SHA-256 tokens |

> **Security**: Always set `ALLOWED_ORIGINS` and `ADMIN_EMAILS` explicitly before exposing the staging or production URL to real users.

---

## 3. Bindings Configured in `cloudflare/wrangler.toml`
- `compatibility_date = "2025-05-01"`
- `compatibility_flags = ["nodejs_compat"]`
- `DB` — D1 database (`paperbuddy-db`, `database_id = "<YOUR_D1_DATABASE_ID>"`, `migrations_dir = "migrations"`)
- `STORAGE` — R2 bucket (`bucket_name = "<YOUR_R2_BUCKET_NAME>"`)
- `AI` — Workers AI binding
- `ASSETS` — Static assets directory `../dist` with `not_found_handling = "single-page-application"`
- `[[rules]]` — `type = "CompiledWasm"`, `globs = ["**/*.wasm"]`, `fallthrough = true` (for `harfbuzz.wasm`)

---

## 4. `harfbuzzjs` WASM Runtime Caveat (Critical Staging Check)
The vector Urdu Nastaliq PDF engine uses `harfbuzzjs` `1.6.4` (`harfbuzz.wasm`, **434 KB**).
- Local `esbuild` bundle check (`--platform=browser --format=esm --conditions=workerd,worker,browser --external:module`) passed with a **1.2 MB** bundle and **zero `node:*` imports**.
- `node_modules/harfbuzzjs/dist/harfbuzz.js` contains a guarded `ENVIRONMENT_IS_NODE` branch that references `await import("module")`; Cloudflare's `nodejs_compat` flag handles this, and `[[rules]] type = "CompiledWasm"` compiles `.wasm` modules at upload time.
- **Required staging test**: Confirm `POST /api/export/pdf` with mixed Urdu + English content succeeds cleanly on live `workerd` (no WASM instantiation error, acceptable CPU time, and clean output rendering).

---

## 5. Step-by-Step Staging Deployment

### Step 1: Install dependencies & build frontend
```bash
npm ci
npm run build
```
Verify `dist/` exists and contains `dist/fonts/NotoNastaliqUrdu-Regular.ttf` and `dist/fonts/NotoNastaliqUrdu-Bold.ttf`.

### Step 2: Authenticate Wrangler
```bash
npx wrangler login
```

### Step 3: Create staging D1 database & R2 bucket
```bash
npx wrangler d1 create paperbuddy-db-staging
npx wrangler r2 bucket create paperbuddy-storage-staging
```
Copy the returned `database_id` into `cloudflare/wrangler.toml` (replacing `<YOUR_D1_DATABASE_ID>`), update `database_name` if needed, and replace `<YOUR_R2_BUCKET_NAME>` with `paperbuddy-storage-staging`.

### Step 4: Review seed migration privacy before applying
`cloudflare/migrations/0002_seed_existing_data.sql` contains **280 idempotent `INSERT OR IGNORE` rows**:
- 1 existing user (`usr_47262f120408d5d7580b`, `lkhioykjn@gmail.com`) with original scrypt password hash preserved verbatim.
- 146 PCTB textbook catalog rows, 4 chapters, 79 questions, 45 answers, 2 source scan records.

> Treat `0002_seed_existing_data.sql` as sensitive migration data. Do not publish it in a public Git repository. If deploying a clean staging environment without existing user credentials, remove or omit that user row before running migrations.

### Step 5: Apply D1 migrations (remote staging)
```bash
npx wrangler d1 migrations apply paperbuddy-db-staging --remote --config cloudflare/wrangler.toml
```

### Step 6: Upload Urdu Nastaliq fonts to R2
```bash
npx wrangler r2 object put paperbuddy-storage-staging/fonts/NotoNastaliqUrdu-Regular.ttf --file public/fonts/NotoNastaliqUrdu-Regular.ttf --remote
npx wrangler r2 object put paperbuddy-storage-staging/fonts/NotoNastaliqUrdu-Bold.ttf --file public/fonts/NotoNastaliqUrdu-Bold.ttf --remote
```
*(The Worker also falls back to `ASSETS` `/fonts/*.ttf` if not found in R2.)*

### Step 7: Configure secrets & environment vars
```bash
npx wrangler secret put RESEND_API_KEY --config cloudflare/wrangler.toml
```
Update `[vars]` in `cloudflare/wrangler.toml` (or Cloudflare Dashboard → Workers → Settings → Variables):
- `ALLOWED_ORIGINS = "https://paper-buddy-worker.<your-subdomain>.workers.dev"`
- `ADMIN_EMAILS = "admin@yourdomain.com"`
- `EMAIL_FROM = "Paper Buddy <no-reply@yourdomain.com>"`
- `APP_ENV = "staging"`

### Step 8: Dry-run & deploy to staging
```bash
npx wrangler deploy --dry-run --outdir=/tmp/pb-wrangler-dryrun --config cloudflare/wrangler.toml
npx wrangler deploy --config cloudflare/wrangler.toml
```

---

## 6. Post-Deploy Staging Verification Checklist
- [ ] `GET /api/health` returns `200`, `workersAiConfigured: true`, `pdfEngine: "harfbuzzjs+bidi-js+pdf-lib"`.
- [ ] Static SPA loads at `/` on desktop and mobile with zero console errors.
- [ ] Migrated user `lkhioykjn@gmail.com` signs in with original password.
- [ ] Logout invalidates the session token (`GET /api/auth/me` returns `401`).
- [ ] Non-admin user receives `403` on `POST /api/kb/catalog/scan`; admin email succeeds.
- [ ] `POST /api/files/upload` accepts PDF/DOCX/XLSX/TXT/JSON and rejects fake magic bytes (`400`).
- [ ] `POST /api/chat/stream` streams `meta` → `delta` → `done` cleanly from Workers AI.
- [ ] `POST /api/chat/regenerate` and `POST /api/chat/edit` preserve owned file attachment context.
- [ ] `POST /api/images/generate` stores PNG in R2 and blocks cross-user reads (`404`).
- [ ] `POST /api/export/pdf` renders bilingual English + Urdu Nastaliq PDF with school PNG logo on live `workerd`.
- [ ] Password-reset email delivers end-to-end via Resend, enforces single-use token, and revokes old sessions.
- [ ] Client-side DOCX export opens cleanly in Microsoft Word / LibreOffice Writer with Urdu Nastaliq styling.

---

## 7. Production Hardening & Rollback Plan

### Before Production Cutover
1. Configure **Cloudflare WAF / Rate Limiting** rules on `/api/auth/*`, `/api/chat/*`, `/api/images/generate`, and `/api/export/pdf` (in-memory isolate buckets inside `cloudflare/src/auth.ts` are per-isolate only).
2. Create dedicated production D1 database (`paperbuddy-db-prod`) and R2 bucket (`paperbuddy-storage-prod`).
3. Verify Workers AI output quality, Urdu fluency, latency, and CPU time limits (consider Workers Paid plan if exporting large multi-page Urdu PDFs concurrently).
4. Record a full D1 export backup before switching DNS:
   ```bash
   npx wrangler d1 export paperbuddy-db-prod --remote --output backup-before-cutover.sql
   ```

### Rollback Procedure
- **Instant Worker rollback**:
  ```bash
  npx wrangler deployments list --config cloudflare/wrangler.toml
  npx wrangler rollback <PREVIOUS_VERSION_ID> --config cloudflare/wrangler.toml
  ```
- **DNS / Traffic rollback**: Point your domain back to the original Express/Node server (`server.ts`, port `3000`), which remains untouched in this repository.
- **Database safety**: All D1 migrations use `CREATE TABLE IF NOT EXISTS` and `INSERT OR IGNORE`; never run destructive `DROP TABLE` scripts during rollback.
