# Paper Buddy — Prioritized Next Steps

Everything achievable inside the local build environment is complete and verified (`21/21` local tests passing, `0` TypeScript errors, `1.2 MB` Worker bundle with `0` `node:*` imports, root Vite build + lint passing, desktop/mobile auth UI inspected cleanly).

The remaining items require **your Cloudflare account credentials, live Wrangler execution, or explicit production approval**:

## Priority 1 — Staging Account Setup (Unblocks All Remote Verification)
1. Provision a **non-production/staging** Cloudflare account setup with D1 (`paperbuddy-db-staging`), R2 (`paperbuddy-storage-staging`), and Workers AI enabled.
2. Replace placeholders in `cloudflare/wrangler.toml` (`<YOUR_D1_DATABASE_ID>`, `<YOUR_R2_BUCKET_NAME>`).
3. Configure staging `[vars]` (`ALLOWED_ORIGINS`, `ADMIN_EMAILS`, `EMAIL_FROM`, `APP_ENV = "staging"`) and secret `RESEND_API_KEY` via `wrangler secret put`.
4. Run `wrangler deploy --dry-run` followed by staging `wrangler deploy` (see `DEPLOYMENT-GUIDE.md`).

## Priority 2 — Live `workerd` & Integration Smoke Tests
1. **HarfBuzz WASM PDF init on `workerd`**: Verify `POST /api/export/pdf` instantiates `harfbuzz.wasm` (`434 KB`) cleanly under Cloudflare `nodejs_compat` + `CompiledWasm` rule, embeds PNG logos, and completes comfortably within Worker CPU/memory limits (benchmark 2-page, 10-page, and 20-page mixed English/Urdu papers).
2. **Real scrypt login test**: Sign in with migrated account `lkhioykjn@gmail.com` using its original password to confirm end-to-end D1 migration compatibility.
3. **Workers AI quality & latency**:
   - Test `@cf/zai-org/glm-4.7-flash` on Urdu/English paper generation, strict JSON validity, and chat streaming (fall back to `@cf/meta/llama-3.3-70b-instruct-fp8-fast` if Urdu quality or JSON adherence lags).
   - Test `@cf/black-forest-labs/flux-1-schnell` image quality and R2 persistence/deletion.
4. **Resend email recovery**: Complete a live forgot-password → email → single-use reset → old-session-revoked cycle.
5. **KB RBAC & attachment reload**: Verify `ADMIN_EMAILS` blocks non-admins (`403`) on `/api/kb/*` mutations and confirm `POST /api/chat/regenerate` and `/api/chat/edit` preserve attached file context from D1/R2.

## Priority 3 — Security & Operational Hardening
1. Enable **Cloudflare WAF & Rate Limiting rules** at the edge (especially `/api/auth/login`, `/api/auth/signup`, `/api/auth/forgot-password`, `/api/images/generate`, and `/api/export/pdf`).
2. Keep `cloudflare/migrations/0002_seed_existing_data.sql` out of public Git repos since it contains the migrated user record's scrypt hash.
3. Optional follow-up: Migrate browser session tokens from `Authorization: Bearer` storage to `HttpOnly; Secure; SameSite=Lax` cookies.
4. Optional follow-up: Move large multi-book PCTB PDF imports to Cloudflare Queues or an external Node/OCR batch worker writing to D1/R2 (Worker inline import caps at 5 books / 25 MB per call).

## Priority 4 — Full Browser E2E Verification (Authenticated Flows)
Because no test password was reset and no live Worker URL exists yet, run an authenticated end-to-end pass on staging covering:
- Signup → Dashboard → Paper Generator → Marks validation → PDF export & DOCX export
- AI Assistant chat streaming → Attach PDF/DOCX/JSON → Regenerate / Edit → Share link → Branch
- Image Studio generation → Download → Delete
- Knowledge Base browse/filter → Admin import HTML / AI question generation → Approve
- Account deletion cascade (`DELETE /api/auth/account`)

## Priority 5 — Production Approval Gate
**Do not cut over production traffic or DNS until:**
- All staging smoke tests above pass with zero regressions.
- Full D1 backup/export and rollback commands are confirmed.
- Cloudflare billing/plan tier is confirmed sufficient for Workers AI usage and PDF CPU limits.
- Explicit owner approval is granted for production deployment.
