# Paper Buddy — Security Report

**Verification date:** 2026-12-27
**Verified remote baseline:** `main` `53225eaf5482261a7444bd4b49a6de297d235618` (repository verified private)
**Git state:** implementation commit `137e811c98b245e01744601d4a9ce6cb2ea1c8e7` pushed on `feat/paper-buddy-production-hardening`; [PR #1](https://github.com/fa7289480-ctrl/Paper-buddy-/pull/1) is OPEN, not merged.
**Files changed:** 29 on this review branch; exact inventory is in `FINAL-HANDOVER.md`.
**Deployment status:** NOT DEPLOYED.

## Git history exposure

The reported commit `e23ad854367592701c845189510866325e943e5f` remains reachable in the real remote history. A content-safe scan identified a scrypt password hash, personal email/identifier data, a database seed migration, and a database-containing ZIP; raw values were not included in this report.

`cloudflare/scripts/cleanup-git-history.sh` was exercised only against a disposable mirror. The dry-run-equivalent before/after comparison found these paths removed from the exposed commit: `NEXT-STEPS.md`, `PaperBuddy-Production-Ready-Candidate.zip`, `cloudflare/migrations/0002_seed_existing_data.sql`; and these paths redacted: `DEPLOYMENT-GUIDE.md`, `FINAL-HANDOVER.md`, `FINAL-TEST-REPORT.md`, `SECURITY-REPORT.md`, `cloudflare/tests/run-all.ts`. After scrubbing, scans of 7 reachable commits and 139 unique blobs found no matches for the targeted hash/email/user-ID categories.

The mirror backup is `C:\Users\HP-Editors\PaperBuddy-offline-mirror-backup-2026-12-27.git` (10,228,544 bytes). It has no configured remote, its `main` ref matches the verified baseline, and `git fsck --full --no-reflogs` passed. It retains sensitive historical objects and must be access-restricted. Physical disconnection and at-rest encryption were not verified; move/retain it in controlled encrypted offline storage before any rewrite. No actual remote rewrite or force-push was performed.

## Code and dependency changes

- KB admin writes fail closed without an explicit admin role/allowlist.
- Cross-user saved-paper/question-bank ID collisions no longer overwrite another user's data; foreign collisions return conflict.
- Password reset eligibility, password update, token consumption, and session revocation are transactional.
- R2 deletion failures are explicit and preserve records for retry rather than falsely reporting successful cleanup.
- Password-reset email provider errors are logged generically without identity/token details.
- DOCX/XLSX ZIP parsing is bounded by expanded size and entry count.
- Removed vulnerable `exceljs`/`cheerio` usage; XLSX extraction uses bounded `fflate`, catalog parsing uses patched `parse5`.
- Express fallback sessions now store token hashes, revoke on logout, and atomically consume password-reset tokens while revoking all sessions. Older JSON databases without a `sessions` property load safely; tokens are never stored raw.

Workspace path/pattern scan found only `.env.example` among dotenv/database/archive/key candidates and no matches for common API-key/private-key formats checked. This is a targeted scan, not proof that no secret exists anywhere.

## Evidence and remaining risks

Commands: `bun audit`; `bunx tsx cloudflare/tests/run-all.ts`; `bun run test:server-auth`; `bunx tsx cloudflare/scripts/check-config.ts`; staging/production preflight checks; disposable-mirror cleanup script and post-rewrite fsck/blob scans; workspace path and credential-pattern scans; read-only `gh api` checks; `bunx wrangler whoami`.

Tests: 22/22 local Worker tests and 1/1 Express auth test passed, including reset/logout, ownership, RBAC, archive validation, and simulated R2 failures. Dependency audit found 0 known vulnerabilities across 460 packages. Live Cloudflare/email tests are BLOCKED/NOT RUN; Wrangler authentication expired. Remaining risks: remote history exposure until owner-approved remediation; rotation/session invalidation required; no distributed rate-limit evidence; deployment settings and secrets unconfigured. Actual staging/production: NOT DEPLOYED.

**REQUIRES OWNER ACTION:** rotate affected or reused passwords, revoke sessions where applicable, review the offline backup, decide on remote history rewrite, provision/configure Cloudflare, and run live security tests. Do not treat repository privacy or credential rotation as erasing historical exposure.
