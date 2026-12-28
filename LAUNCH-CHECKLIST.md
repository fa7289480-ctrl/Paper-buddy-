# Paper Buddy — Tomorrow's Production Launch Checklist

Complete each gate **in order**. Do not proceed to production cutover until all Gates 1–4 are checked off.

## Gate 1 — Security & GitHub Protection (Do Immediately)
- [ ] Change password on the affected Paper Buddy account (and any service reusing that password).
- [ ] Choose repository action for commit `e23ad854`:
  - [ ] **Option A (Fastest)**: Switch `fa7289480-ctrl/Paper-buddy-` to **Private** in GitHub Settings.
  - [ ] **Option B (If Public)**: Take offline mirror backup, approve `git-filter-repo` history rewrite + force-push, and independently re-clone to verify `0` hits in `git rev-list --all`.
- [ ] Confirm `HEAD` stays free of `data/`, `.env`, `*.zip`, and private SQL exports.

## Gate 2 — Cloudflare Staging Setup & Live Tests (`--env staging`)
- [ ] Provision `paperbuddy-db-staging`, `paperbuddy-storage-staging`, and Workers AI binding.
- [ ] Populate `[env.staging]` in `cloudflare/wrangler.toml` (`database_id`, `bucket_name`, `ALLOWED_ORIGINS`, `EMAIL_FROM`).
- [ ] Move saved papers, question-bank items, school settings, and activity history from browser-global `localStorage` to account-scoped D1 APIs; test legacy-data migration and account switching.
- [ ] Configure Google OAuth or remove/disable the sign-in option; the current button only reports that Google sign-in is not set up.
- [ ] Run `npx wrangler secret put RESEND_API_KEY --env staging --config cloudflare/wrangler.toml`.
- [ ] Run `npx tsx cloudflare/scripts/check-config.ts --env staging` → **0 FAIL**.
- [ ] Apply `0001_initial.sql` + `0002_seed_public_kb.sql` and upload Urdu fonts to staging R2.
- [ ] Deploy staging (`npx wrangler deploy --env staging --config cloudflare/wrangler.toml`).
- [ ] **Live smoke tests on staging**:
  - [ ] `GET /api/health` → `200`, `workersAiConfigured: true`.
  - [ ] Signup / login / logout (`401` after revoke) / `logout-all` / single-use password reset email via Resend.
  - [ ] Cross-user isolation (`404` on other user's conversations, files, images, papers).
  - [ ] Non-admin gets `403` on KB mutations; admin permissions are granted only through explicit operator-controlled D1 role provisioning.
  - [ ] Workers AI chat streaming (`glm-4.7-flash`), attachment reload on `regenerate`/`edit`, and paper generation Urdu quality check.
  - [ ] Image Studio (`flux-1-schnell`) → R2 save/read/delete.
  - [ ] **Live `workerd` `harfbuzz.wasm` PDF test**: export 2-page, 10-page, and 20-page bilingual English/Urdu PDFs (with PNG logo) and verify CPU time & visual layout.
  - [ ] Bilingual English/Urdu DOCX export opens cleanly in Word / LibreOffice Writer.
  - [ ] Desktop (`1280×800`) and mobile (`390×844`) authenticated E2E browser walkthrough (`0` console errors).

## Gate 3 — Production Preparation (`--env production`)
- [ ] Provision **separate** `paperbuddy-db-production` and `paperbuddy-storage-production`.
- [ ] Populate `[env.production]` in `cloudflare/wrangler.toml` and run `npx tsx cloudflare/scripts/check-config.ts --env production` → **0 FAIL, 0 WARN**.
- [ ] Set `RESEND_API_KEY` secret for `--env production`.
- [ ] Apply public schema + public KB seed; take a verified `wrangler d1 export` backup (`chmod 600`).
- [ ] Configure Cloudflare WAF / Rate Limiting rules on `/api/auth/*`, `/api/chat/*`, `/api/images/generate`, `/api/export/pdf`.
- [ ] Verify custom domain HTTPS/SSL certificate is ready.

## Gate 4 — Explicit Launch Approval & Go-Live
- [ ] Owner explicitly approves production deployment, DNS switch, and any paid plan changes.
- [ ] Deploy `--env production`, verify `/api/health` and core user flows, monitor Worker logs for 30 minutes.
- [ ] Keep `ROLLBACK-GUIDE.md` open and previous version ID recorded.

## Post-Launch Maintenance (Non-Blocking)
- [ ] Replace `exceljs` in legacy `server/files.ts` with `fflate` and upgrade `cheerio` when upstream patches ship (`bun audit` 12 transitive advisories).
- [ ] Optional: code-split `dist/assets/index-*.js` (`3.5 MB` uncompressed) for faster cold mobile loads.
