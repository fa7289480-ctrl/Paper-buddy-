# Paper Buddy — Production Deployment Guide (Cloudflare)

> **STRICT RULE**: Deploy and verify **staging** first (`--env staging`). Never deploy `--env production`, change DNS, or enable paid billing without explicit owner approval.

## 1. Services Used (No Supabase / No Unapproved Paid Services)
- Cloudflare **Workers** (`hono`)
- Cloudflare **D1** (SQLite)
- Cloudflare **R2** (uploads, generated images, Urdu fonts, KB PDFs)
- Cloudflare **Workers AI** (`@cf/zai-org/glm-4.7-flash`, `@cf/black-forest-labs/flux-1-schnell`)
- Static **Assets** binding (`../dist`)
- Optional: **Resend** REST API for password-reset emails (`RESEND_API_KEY` + `EMAIL_FROM`)

## 2. Environment Separation (`cloudflare/wrangler.toml`)
`cloudflare/wrangler.toml` isolates `[env.staging]` (`paper-buddy-worker-staging`) and `[env.production]` (`paper-buddy-worker-production`) with separate `database_id`, `bucket_name`, and `APP_ENV` values. Run the pre-flight gate before every deploy:
```bash
npx tsx cloudflare/scripts/check-config.ts --env staging
npx tsx cloudflare/scripts/check-config.ts --env production
```
The script exits `1` if any placeholder remains or if staging and production share a D1 ID or R2 bucket.

## 3. Staging Deployment (`--env staging`)
```bash
bun install --frozen-lockfile
bun run build
npx wrangler login

# Create isolated staging resources
npx wrangler d1 create paperbuddy-db-staging
npx wrangler r2 bucket create paperbuddy-storage-staging
# Paste real database_id and bucket_name into [env.staging] in cloudflare/wrangler.toml

# Apply public schema + public-only KB seed (0 personal accounts)
npx wrangler d1 migrations apply paperbuddy-db-staging --remote --env staging --config cloudflare/wrangler.toml

# Upload Urdu Nastaliq fonts to staging R2 (ASSETS fallback also exists in dist/fonts/)
npx wrangler r2 object put paperbuddy-storage-staging/fonts/NotoNastaliqUrdu-Regular.ttf --file public/fonts/NotoNastaliqUrdu-Regular.ttf --remote
npx wrangler r2 object put paperbuddy-storage-staging/fonts/NotoNastaliqUrdu-Bold.ttf --file public/fonts/NotoNastaliqUrdu-Bold.ttf --remote

# Configure staging vars in cloudflare/wrangler.toml:
#   ALLOWED_ORIGINS = "https://paper-buddy-worker-staging.<your-subdomain>.workers.dev"
#   EMAIL_FROM      = "Paper Buddy <no-reply@<your-domain>>"
# Set secret:
npx wrangler secret put RESEND_API_KEY --env staging --config cloudflare/wrangler.toml

# Pre-flight + dry-run + deploy
npx tsx cloudflare/scripts/check-config.ts --env staging
npx wrangler deploy --dry-run --env staging --outdir=/tmp/pb-dry-staging --config cloudflare/wrangler.toml
npx wrangler deploy --env staging --config cloudflare/wrangler.toml
```

Admin authorization is role-based. Verify an administrator's identity outside the signup flow, then have an authorized operator assign the role by the account's verified D1 user ID. Never grant admin rights from a public email claim or an email allowlist.

Node-backend upgrade note: existing stateless bearer tokens have no stored session records and will require users to sign in again after this revocation change is deployed.

Production blocker: saved papers, the question bank, school settings, and activity history currently use origin-wide browser `localStorage` keys instead of account-scoped D1 APIs. They do not sync across devices and can be exposed when another account uses the same browser. Migrate them to the existing owner-scoped APIs (including a deliberate legacy-data migration) before claiming SaaS persistence.

## 4. Production Deployment (`--env production` — Approval Required)
1. Confirm **every** staging check passes (including live `harfbuzz.wasm` PDF rendering, Workers AI Urdu quality, R2 I/O, auth/reset email, desktop & mobile browsers, and CPU/latency limits).
2. Confirm GitHub history exposure (`e23ad854`) is resolved (repo private or rewritten + verified) and affected passwords rotated.
3. Create **separate** production resources:
   ```bash
   npx wrangler d1 create paperbuddy-db-production
   npx wrangler r2 bucket create paperbuddy-storage-production
   ```
4. Configure `[env.production]` in `cloudflare/wrangler.toml` with production `database_id`, `bucket_name`, `ALLOWED_ORIGINS` (exact HTTPS production domain), and `EMAIL_FROM`.
5. Set production secrets:
   ```bash
   npx wrangler secret put RESEND_API_KEY --env production --config cloudflare/wrangler.toml
   ```
6. **Take a pre-migration D1 backup** (if DB already has data):
   ```bash
   npx wrangler d1 export paperbuddy-db-production --remote --output backup-prod-pre-launch.sql
   ```
7. Apply public schema + public KB seed:
   ```bash
   npx wrangler d1 migrations apply paperbuddy-db-production --remote --env production --config cloudflare/wrangler.toml
   ```
8. *(Optional — only if migrating existing local accounts)* Export privately **outside the repo** with forced password reset, apply, then shred:
   ```bash
   npx tsx cloudflare/scripts/migrate-json-to-d1.ts --include-private-accounts --out /tmp/pb-private.sql --force-password-reset
   npx wrangler d1 execute paperbuddy-db-production --remote --env production --file=/tmp/pb-private.sql --config cloudflare/wrangler.toml
   shred -u /tmp/pb-private.sql || rm -f /tmp/pb-private.sql
   ```
9. Upload Urdu Nastaliq fonts to `paperbuddy-storage-production`.
10. Run pre-flight gate, dry-run, and deploy:
    ```bash
    npx tsx cloudflare/scripts/check-config.ts --env production
    npx wrangler deploy --dry-run --env production --outdir=/tmp/pb-dry-prod --config cloudflare/wrangler.toml
    npx wrangler deploy --env production --config cloudflare/wrangler.toml
    ```

## 5. Domain, DNS, SSL & Rate-Limiting Checklist
- [ ] Add Custom Domain in Cloudflare Dashboard → Workers → `paper-buddy-worker-production` → Settings → Domains & Routes.
- [ ] Verify HTTPS certificate status is **Active** (Full/Strict TLS) and HTTP redirects to HTTPS.
- [ ] Configure **Cloudflare WAF / Rate Limiting** rules on `/api/auth/*`, `/api/chat/*`, `/api/images/generate`, and `/api/export/pdf` (in-memory isolate limits inside `auth.ts` are per-isolate only).
- [ ] Verify `ALLOWED_ORIGINS` matches the exact production `https://` origin (no trailing slash, no `*`).
- [ ] Verify `harfbuzz.wasm` (`434 KB`, `CompiledWasm` + `nodejs_compat`) initializes cleanly on live `workerd` under load (consider Workers Paid plan only if CPU time limits are hit on >20-page Urdu PDF exports — requires owner billing approval).
