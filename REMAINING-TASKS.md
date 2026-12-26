# Paper Buddy — Remaining Tasks & External Approval Checklist

Everything safe to complete inside this local environment is finished and verified. The items below require **your GitHub ownership decision, password rotation, Cloudflare credentials, or explicit production approval**.

---

## Priority 1 — Immediate Account & GitHub Protection (Action Required Today)
1. **Change password on the affected Paper Buddy account** (and on any other website/service where that password was reused), because its `scrypt` password hash was exposed in GitHub commit `e23ad854`.
2. **Decide how to handle public GitHub history** (`https://github.com/fa7289480-ctrl/Paper-buddy-.git`):
   - **Option A (Fastest)**: Make the GitHub repository **Private** immediately.
   - **Option B (If keeping public)**: Explicitly approve rewriting Git history (removing `cloudflare/migrations/0002_seed_existing_data.sql`, `PaperBuddy-Production-Ready-Candidate.zip`, and redacting personal identifiers from commit `e23ad854`, then force-pushing). *Warning: history rewriting changes commit SHAs, affects forks/clones, and requires GitHub cache clearing.*
3. **Commit only clean files going forward**: Do **not** commit `data/`, `.env`, `*.zip`, or any exported private SQL file. `.gitignore` has been hardened to block these automatically.

## Priority 2 — Cloudflare Staging Provisioning & Live Verification
1. Provision staging **D1**, **R2**, and **Workers AI** resources in your Cloudflare account.
2. Replace placeholders in `cloudflare/wrangler.toml` and configure `ALLOWED_ORIGINS`, `ADMIN_EMAILS`, `EMAIL_FROM`, and `RESEND_API_KEY` (`wrangler secret put`).
3. Apply `0001_initial.sql` + `0002_seed_public_kb.sql` to staging D1; if migrating existing accounts, use the private `--out` + `--force-password-reset` workflow in `DEPLOYMENT-GUIDE.md` and shred/delete the file immediately after import.
4. Run `npx wrangler deploy --dry-run` and deploy to **staging**.
5. Execute live tests against staging:
   - `harfbuzz.wasm` (`434 KB`) startup & CPU time on `workerd` (`POST /api/export/pdf` for 2, 10, and 20 pages)
   - Workers AI quality/Urdu fluency/latency (`@cf/zai-org/glm-4.7-flash` and `@cf/black-forest-labs/flux-1-schnell`)
   - Live R2 upload/download/delete + cross-user isolation
   - Live Resend password-reset email delivery & single-use token verification
   - Full authenticated desktop + mobile browser E2E walkthrough

## Priority 3 — Scheduled Maintenance & Hardening
1. **Legacy Node dependency upgrades** (`bun audit` reported 12 advisories: 4 high, 8 moderate):
   - Replace `exceljs` in `server/files.ts` with `fflate` (matching the Worker implementation) to eliminate `unzipper` & `uuid` advisories.
   - Monitor/upgrade `cheerio` in `server/kbImporter.ts` when patched upstream versions are released.
2. **Edge rate limiting**: Configure Cloudflare WAF / Rate Limiting rules on `/api/auth/*`, `/api/chat/*`, `/api/images/generate`, and `/api/export/pdf`.
3. **Frontend bundle optimization (optional)**: Code-split heavy export libraries (`pdfjs-dist`, `docx`, `jspdf`, `highlight.js`) from `dist/assets/index-*.js` (`3.5 MB` uncompressed) to improve initial page load on slow connections.
4. **Large KB PDF ingestion (optional)**: Move bulk multi-book OCR/PDF imports to Cloudflare Queues or an external batch runner writing to D1/R2.

## Priority 4 — Explicit Production Cutover Gate
**Do NOT deploy to production, change DNS, switch traffic, or enable billing until:**
- GitHub exposure remediation is complete and affected passwords are rotated.
- Every staging verification check in `DEPLOYMENT-GUIDE.md` passes.
- D1 backup & rollback procedures are confirmed.
- You explicitly approve production deployment.
