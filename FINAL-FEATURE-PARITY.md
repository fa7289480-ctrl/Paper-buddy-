# Paper Buddy — Feature and Route Parity Evidence

**Verification date:** 2026-12-27
**Verified remote baseline:** `main` `53225eaf5482261a7444bd4b49a6de297d235618`
**Git state:** implementation commit `137e811c98b245e01744601d4a9ce6cb2ea1c8e7` pushed on `feat/paper-buddy-production-hardening`; [PR #1](https://github.com/fa7289480-ctrl/Paper-buddy-/pull/1) is OPEN, not merged.
**Actual Cloudflare deployment:** NOT DEPLOYED.

## What was verified

The automated route-presence test found all 60 `/api/*` route paths in legacy `server.ts` represented in `cloudflare/src/index.ts`, plus 9 additional Worker sync/security routes. The test found no route-path duplicates or `501` placeholders. This establishes route presence only; it is not proof every request contract or live dependency behaves identically.

The 22-case local Worker suite exercised signup/login/logout/reset and revocable sessions; cross-user ownership; CORS/SSRF guards; file parsing and upload; mocked AI stream and image storage; knowledge-base reads; RBAC; PDF/DOCX generation; and simulated R2 failure recovery. A local SQLite backup drill verified restore parity for 19 tables and idempotent migrations.

The 1-case Express regression confirms persistent hashed sessions, logout revocation, atomic one-use password reset/session invalidation, and backward-compatible loading of JSON databases created before sessions were added. Local browser smoke confirmed login and account-creation views at desktop and mobile viewport sizes without horizontal overflow.

## Evidence limits

The Worker suite uses local/in-memory SQLite and R2 plus mocked Workers AI. Live D1, R2, Workers AI, email, and Cloudflare `workerd` behavior were not tested. Authenticated browser workflows, accessibility, and actual Urdu user rendering were not browser-verified. PDF/DOCX generation passed local tests, not live staging.

Commands: `bunx tsx cloudflare/tests/run-all.ts` (22/22 PASS); `bun run test:server-auth` (1/1 PASS); `bunx tsx cloudflare/scripts/verify-d1-backup.ts` (PASS); `bun run build` (PASS); type checks and audit (PASS); Wrangler `whoami` BLOCKED by expired auth. Staging/production preflights each report 2 FAIL / 3 WARN; Wrangler dry-run rejects placeholder R2 names. No failed test assertions; live integration is BLOCKED/NOT RUN.

## Status and requirements

Features remain in the existing React application; no replacement app or Supabase dependency was introduced. The restored educational outlines are original sample data, not official curriculum content. Release requires actual Cloudflare resources/configuration, email setup, live security/functional tests, responsive/accessibility review, and owner resolution of the reachable history exposure. Staging and production are NOT DEPLOYED.
