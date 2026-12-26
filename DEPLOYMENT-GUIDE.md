# Paper Buddy — Cloudflare Staging Deployment Guide

> **Important**: No Cloudflare resources have been created, modified, or deployed from this environment. Always deploy to **staging** first, never production, until every check in Section 5 passes and the owner explicitly approves cutover.

---

## 1. Architecture & Services Used (Zero Supabase / Zero External Paid AI)
- **Cloudflare Workers** (`hono`)
- **Cloudflare D1** (SQLite — schema + public KB seed)
- **Cloudflare R2** (uploads, generated images, Urdu Nastaliq fonts, KB PDFs)
- **Cloudflare Workers AI** (`@cf/zai-org/glm-4.7-flash`, `@cf/black-forest-labs/flux-1-schnell`)
- **Static Assets (`ASSETS`)** serving Vite `dist/`
- **Optional**: Resend REST API (`RESEND_API_KEY` + `EMAIL_FROM`) for password-reset emails

---

## 2. Environment Variables & Secrets (`cloudflare/wrangler.toml`)

| Name | Type | Default | Purpose |
|---|---|---|---|
| `DEFAULT_TEXT_MODEL` | `[vars]` | `@cf/zai-org/glm-4.7-flash` | Default Workers AI text/JSON model |
| `DEFAULT_IMAGE_MODEL` | `[vars]` | `@cf/black-forest-labs/flux-1-schnell` | Default Workers AI image model |
| `ALLOWED_ORIGINS` | `[vars]` | `""` | Exact HTTPS origins allowed by CORS |
| `ADMIN_EMAILS` | `[vars]` | `""` | Comma-separated Knowledge Base admin emails |
| `EMAIL_FROM` | `[vars]` | `""` | Verified sender address for password resets |
| `APP_ENV` | `[vars]` | `"staging"` | Environment label in `/api/health` |
| `RESEND_API_KEY` | **Secret** | *(unset)* | Set via `wrangler secret put RESEND_API_KEY` |
| `SESSION_SECRET` | **Secret** | *(optional)* | Auxiliary slot (sessions use random D1 SHA-256 tokens) |

---

## 3. Safe D1 Migration Workflow (Public KB vs. Private Accounts)

### Step A — Public Schema + Non-Personal PCTB Knowledge Base (Safe in Git)
`cloudflare/migrations/0001_initial.sql` and `cloudflare/migrations/0002_seed_public_kb.sql` contain **zero** personal accounts, emails, user IDs, or password hashes (`146` books, `4` chapters, `79` questions, `45` answers, `2` scans).

```bash
npx wrangler d1 create paperbuddy-db-staging
npx wrangler r2 bucket create paperbuddy-storage-staging
# Copy returned database_id and bucket_name into cloudflare/wrangler.toml
npx wrangler d1 migrations apply paperbuddy-db-staging --remote --config cloudflare/wrangler.toml
```

### Step B — Optional Private Account Migration (NEVER Commit to Git!)
If migrating existing local accounts from `data/paperbuddy-db.json` into D1:
```bash
# Export to a secure path OUTSIDE the repo with file mode 0600
# Pass --force-password-reset to require password rotation on first login (strongly recommended!)
npx tsx cloudflare/scripts/migrate-json-to-d1.ts \
  --include-private-accounts \
  --out /tmp/pb-private-accounts.sql \
  --force-password-reset

# Apply directly to staging D1
npx wrangler d1 execute paperbuddy-db-staging --remote --file=/tmp/pb-private-accounts.sql --config cloudflare/wrangler.toml

# Immediately delete the temporary file
shred -u /tmp/pb-private-accounts.sql || rm -f /tmp/pb-private-accounts.sql
```

---

## 4. Upload Fonts, Set Secrets & Deploy to Staging
```bash
npm ci
npm run build
npx wrangler login

# Upload Urdu Nastaliq fonts to R2 (ASSETS fallback also exists in dist/fonts/)
npx wrangler r2 object put paperbuddy-storage-staging/fonts/NotoNastaliqUrdu-Regular.ttf --file public/fonts/NotoNastaliqUrdu-Regular.ttf --remote
npx wrangler r2 object put paperbuddy-storage-staging/fonts/NotoNastaliqUrdu-Bold.ttf --file public/fonts/NotoNastaliqUrdu-Bold.ttf --remote

# Configure secrets & vars
npx wrangler secret put RESEND_API_KEY --config cloudflare/wrangler.toml

# Dry-run & deploy to staging
npx wrangler deploy --dry-run --outdir=/tmp/pb-wrangler-dryrun --config cloudflare/wrangler.toml
npx wrangler deploy --config cloudflare/wrangler.toml
```

### `harfbuzz.wasm` Runtime Note
`cloudflare/wrangler.toml` enables `compatibility_flags = ["nodejs_compat"]` and `[[rules]] type = "CompiledWasm"` for `**/*.wasm` (`harfbuzz.wasm`, `434 KB`). Verify live WASM initialization and CPU time immediately on staging using `POST /api/export/pdf` with mixed English + Urdu content.

---

## 5. Staging Verification Checklist
- [ ] `GET /api/health` returns `200`, `workersAiConfigured: true`, `pdfEngine: "harfbuzzjs+bidi-js+pdf-lib"`.
- [ ] Desktop & mobile SPA load cleanly with zero console errors.
- [ ] Signup, login, logout (`401` on token reuse), `logout-all`, and single-use password reset work end-to-end.
- [ ] Cross-user isolation blocks accessing another user's conversations, files, images, and papers (`404`).
- [ ] Non-admin gets `403` on KB mutation endpoints when `ADMIN_EMAILS` is configured.
- [ ] File upload accepts PDF/DOCX/XLSX/TXT/JSON and rejects fake magic bytes (`400`).
- [ ] Workers AI chat streaming (`meta` → `delta` → `done`), attachment reload on `regenerate`/`edit`, and Image Studio R2 storage work live.
- [ ] Bilingual Urdu/English PDF export (with PNG school logo) initializes `harfbuzz.wasm` cleanly on `workerd`.
- [ ] Bilingual Urdu/English DOCX export opens cleanly in Microsoft Word / LibreOffice Writer.
- [ ] Error handling & response latency profiled across 2-page, 10-page, and 20-page PDF exports.

---

## 6. Rollback Plan
- **Worker rollback**: `npx wrangler deployments list --config cloudflare/wrangler.toml` then `npx wrangler rollback <PREVIOUS_VERSION_ID> --config cloudflare/wrangler.toml`.
- **Origin rollback**: Route traffic back to the untouched Express + Vite server (`server.ts`, port `3000`).
- **Database backup before production cutover**: `npx wrangler d1 export paperbuddy-db-prod --remote --output backup-before-cutover.sql` *(do not commit backups to Git!)*.
