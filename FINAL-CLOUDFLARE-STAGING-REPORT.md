# Paper Buddy — Cloudflare Staging Report

**Verification date:** 2026-12-27
**Verified remote baseline:** `main` `53225eaf5482261a7444bd4b49a6de297d235618`
**Git state:** implementation commit `137e811c98b245e01744601d4a9ce6cb2ea1c8e7` pushed on `feat/paper-buddy-production-hardening`; [PR #1](https://github.com/fa7289480-ctrl/Paper-buddy-/pull/1) is OPEN, not merged.
**Files changed:** 29 on this review branch; exact inventory is in `FINAL-HANDOVER.md`.
**Staging status:** BLOCKED — NOT DEPLOYED. **Production:** NOT DEPLOYED.

## Local checks

The former `cloudflare/wrangler.toml` copy contained separated local, staging, and production bindings, but staging/production resource names were placeholders. The canonical config is now the repository-root `wrangler.toml`.

The command results below are historical checks from the earlier nested-config checkout. The latest local verification and current placeholder blockers are recorded in `GITHUB-UPLOAD-README.md`.

Commands and results from that earlier checkout:

- `bunx tsx cloudflare/scripts/check-config.ts`: PASS, 0 FAIL / 0 WARN.
- `bunx tsx cloudflare/scripts/check-config.ts --env staging`: 2 FAIL / 3 WARN.
- `bunx tsx cloudflare/scripts/check-config.ts --env production`: 2 FAIL / 3 WARN.
- `bunx wrangler deploy --dry-run --outdir="$env:TEMP\paper-buddy-wrangler-dryrun-staging" --env staging`: BLOCKED; Wrangler rejects the placeholder R2 bucket names. No deployment request was made.
- `bunx wrangler whoami`: BLOCKED; cached Cloudflare authentication expired, so no account resources could be listed.
- Local Worker test suite: 22/22 PASS with in-memory D1/R2 and mocked Workers AI; this is not live staging evidence.
- Express session regression: 1/1 PASS; local desktop/mobile login/signup smoke has no horizontal overflow.

## Required configuration and tests

Owner must create distinct real staging D1/R2 resources, set their IDs and valid bucket names, configure an exact HTTPS `ALLOWED_ORIGINS`, `EMAIL_FROM`, and Wrangler `RESEND_API_KEY` secret, then apply migrations, upload required fonts, and deploy staging. Do not configure `ADMIN_EMAILS`; provision admin roles only through a trusted operator using persisted D1 roles after independently verifying account ownership. No values should be invented or committed as secrets.

After deployment, verify auth/signup/login/logout/reset email, cross-account isolation, admin denials, D1 migrations, R2 upload/download/delete, Workers AI streaming/image generation, bilingual PDF/DOCX exports, CORS, rate limits, and desktop/mobile browser flows. Real Cloudflare credentials/resources and browser-based live checks were unavailable and are BLOCKED/NOT RUN.

## Security and external status

The reported exposed Git commit remains reachable in the private remote; owner approval is required before any real history rewrite. Rotate affected/reused passwords and invalidate sessions. Distributed rate limiting still requires Cloudflare WAF/rate-limit rules. Commands/test counts and build/audit results are recorded in `FINAL-TEST-REPORT.md`. No staging or production deployment, DNS change, or production data change occurred; the implementation commit is pushed and PR #1 is OPEN.
