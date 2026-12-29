# Paper Buddy — Test Report

**Verification date:** 2026-12-27
**Verified remote baseline:** `main` `53225eaf5482261a7444bd4b49a6de297d235618`
**Git state:** implementation commit `137e811c98b245e01744601d4a9ce6cb2ea1c8e7` pushed on `feat/paper-buddy-production-hardening`; [PR #1](https://github.com/fa7289480-ctrl/Paper-buddy-/pull/1) is OPEN, not merged.
**Files changed:** 29 on this review branch; exact inventory is in `FINAL-HANDOVER.md`.
**Actual deployment:** NOT DEPLOYED.

## Results

| Check | Result |
|---|---|
| `bun install --frozen-lockfile` | PASS; no lockfile changes reported |
| `bun run lint` (root TypeScript check) | PASS |
| `bunx tsc -p cloudflare/tsconfig.json --noEmit` | PASS |
| `bunx tsx cloudflare/tests/run-all.ts` | 22 PASS, 0 failed |
| `bun run test:server-auth` | 1 PASS, 0 failed |
| `bunx tsx cloudflare/scripts/verify-d1-backup.ts` | PASS; 19 tables, 100% row parity, migrations reapplied |
| `bun run build` | PASS; 2,353 modules; entry 311.19 kB / 95.89 kB gzip |
| `bun audit` | PASS; 0 known vulnerabilities across 460 packages |
| `bunx tsx cloudflare/scripts/check-config.ts` | PASS; 0 FAIL / 0 WARN for local configuration |
| Staging/production config preflight | Each: 2 FAIL / 3 WARN (placeholder IDs/names, missing origins/admin/email settings) |
| Worker ESM esbuild bundle with externalized Cloudflare Node-compat imports | PASS; 1,194,725 bytes; no `node:` imports |
| `gh pr checks 1 --repo fa7289480-ctrl/Paper-buddy-` | NOT RUN; GitHub reported no checks for the branch |
| Wrangler staging `deploy --dry-run` | BLOCKED; invalid placeholder R2 bucket names rejected before deploy |
| `bunx wrangler whoami` | BLOCKED; cached Cloudflare auth token expired |
| Local UI smoke at 1280×800 and 390×844 | Login and account-creation views rendered; no horizontal overflow |

The Vite build still warns that the on-demand `docxExport` chunk is 676.77 kB (211.46 kB gzip). The initial frontend entry is much smaller after route splitting. A first generic esbuild invocation failed to resolve Node's built-in `module`; rerunning with Cloudflare Node-compat imports externalized passed. This is not a live Worker deployment test.

## Local suite coverage and limitations

The 22-case Worker suite covers migration contents, password hash compatibility, signup/login/logout/reset, cross-user ownership, CORS/SSRF guards, document parsing, mocked Workers AI/R2, KB reads, route presence (60/60 legacy paths plus 9 additions), bilingual PDF/DOCX output, RBAC, and simulated storage-cleanup failures. The separate Express test covers persisted logout, atomic single-use password reset/session invalidation, and legacy database compatibility. SQLite, R2, and Workers AI in the Worker suite are local/in-memory/mocked, not remote Cloudflare services.

Live D1/R2/Workers AI/email, authenticated browser E2E, accessibility, deployment, and production checks: BLOCKED or NOT RUN. The unauthenticated login/account-creation viewport smoke is the only browser check performed. No staging credentials/resources were available. The Worker dry-run failure is a configuration blocker, not a passed deployment.

## Commands and status

Commands run: `bun install --frozen-lockfile`; `bun run lint`; `bunx tsc -p cloudflare/tsconfig.json --noEmit`; `bunx tsx cloudflare/tests/run-all.ts`; `bun run test:server-auth`; `bunx tsx cloudflare/scripts/verify-d1-backup.ts`; `bun run build`; `bun audit`; `bunx tsx cloudflare/scripts/check-config.ts` (local/staging/production); Worker esbuild bundle; `gh pr checks 1 --repo fa7289480-ctrl/Paper-buddy-`; Wrangler staging dry-run and `whoami`; local browser smoke checks.

Passed: 22/22 Worker cases, 1/1 Express auth case, backup drill, type checks, frontend build, audit, local config, Worker bundle, and login/signup desktop/mobile smoke. Failed assertions: 0. GitHub PR checks were NOT RUN; GitHub reported no checks for the branch. Blocked: staging/production config and Wrangler dry-run due to missing real resource names/IDs/config; account inspection blocked by expired auth. Bun install blocked three lifecycle scripts; no script approval was granted, and build/tests passed. External setup and live credentials are required. Outstanding security risk: exposed historical Git objects remain reachable. No deployment.
