# Paper Buddy — API Route & Feature Parity Matrix

Verified automatically by `cloudflare/tests/run-all.ts` and duplicate-route check:
- **Original Express `/api/*` routes in `server.ts`**: **60**
- **Matched in `cloudflare/src/index.ts`**: **60 / 60 (100%)**
- **Extra D1 sync & security routes added**: **9**
- **Total unique Worker routes**: **69 (0 duplicates)**
- **HTTP `501` placeholders**: **0**
- **Supabase dependencies**: **0**

## 1. Product Feature Parity Summary
| Feature | Express App | Cloudflare Candidate | Status |
|---|---|---|---|
| AI Paper Generation | Gemini + local KB | Workers AI (`glm-4.7-flash`) + D1 KB | Code parity (live AI untested) |
| PCTB Knowledge Base | JSON store (`146` books, `4` ch, `79` Q, `45` A) | D1 public seed `0002_seed_public_kb.sql` | Local SQLite verified |
| Questions & Answers | Separate answer storage | Separate `kb_answers` table | Local SQLite verified |
| A4 Paper Editor & Templates | React UI + `localStorage` | React UI + optional D1 sync routes | Preserved intact |
| Answer Keys & Marking Schemes | React UI + PDF/DOCX | React UI + HarfBuzz PDF / `docx` | Local verified |
| Quality Checker | Client-side validation | Preserved intact | Preserved intact |
| Chat & File Uploads | Gemini SSE + disk | Workers AI SSE (`AbortSignal`) + R2 + `fflate` (PDF/DOCX/XLSX/TXT/CSV/JSON) | Mocked local verified |
| Image Studio | Gemini Image + disk | Workers AI (`flux-1-schnell`) + R2 | Mocked local verified |
| PDF Export (Urdu Nastaliq + English) | Headless Chromium | `pdf-lib` + `harfbuzzjs` (`1.6.4` WASM) + `bidi-js` + PNG/JPEG logo | Local visual verified (live `workerd` pending) |
| DOCX Export (Urdu + English) | Client-side `docx` (`9.20.0`) | Preserved intact | OOXML archive verified |
| Authentication & Account Mgmt | Node `scrypt` + HMAC | Cross-runtime `scrypt` + D1 SHA-256 revocable sessions + single-use resets + delete cascade | Local verified |

## 2. REST & SSE Route Matrix
- **System & Health (2)**: `GET /api/health`, `GET /api/models`
- **Auth & Account (8 + 1 new)**: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/logout-all` *(new)*, `GET /api/auth/me`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `PATCH /api/auth/profile`, `DELETE /api/auth/account`
- **Settings, Usage & Export (4)**: `GET /api/settings`, `PATCH /api/settings`, `GET /api/usage`, `GET /api/export`
- **Conversations & Sharing (10)**: `GET /api/conversations`, `POST /api/conversations`, `GET/PATCH/DELETE /api/conversations/:id`, `DELETE /api/conversations`, `POST/DELETE /api/conversations/:id/share`, `POST /api/conversations/:id/branch`, `GET /api/shared/:token`
- **Files (4)**: `GET /api/files`, `POST /api/files/upload` (incl. `.json`, 15 MB, magic bytes), `GET /api/files/:id/content`, `DELETE /api/files/:id`
- **AI Chat SSE (3)**: `POST /api/chat/stream` (`AbortSignal`), `POST /api/chat/regenerate` (reloads owned attachments), `POST /api/chat/edit` (reloads owned attachments)
- **Image Studio (4)**: `GET /api/images`, `POST /api/images/generate`, `GET /api/images/:id/file`, `DELETE /api/images/:id`
- **Papers AI & Sync (2 + 8 new)**: `POST /api/papers/generate`, `POST /api/papers/enhance-question`, `GET/POST/DELETE /api/papers(/:id)`, `GET/POST/DELETE /api/question-bank(/:id)`, `GET/PUT /api/school-settings`
- **PCTB Knowledge Base (22)**: `stats`, `availability`, `books`, `books/:id`, `books/:id/chapters`, `books/:id/pages`, `questions`, `answers/:questionId`, `jobs`, plus role-protected admin operations: `catalog/scan`, `catalog/import-html`, `books/add-url`, `books/upload-pdf`, `import/start`, `import/resume`, `import/pause`, `import/retry-failed`, `books/:id/reprocess`, `books/:id/generate-ai-questions`, `books/:id/approve`, `PATCH questions/:id`, `PATCH pages/:bookId/:pageNum`. Admin roles must be provisioned by a trusted operator after verifying account ownership.
- **PDF Export (1)**: `POST /api/export/pdf` (bounds: `sections <= 30`, `questions <= 150`, logo `<= 3.2 MB` data URL)

## 3. Known Differences & Limits
- Pure-JS PDF extraction returns an honest `empty` status for scanned/image-only PDFs (no fake OCR).
- Inline Worker KB import processes up to 5 PDFs per call (25 MB cap); large bulk imports belong in Cloudflare Queues or an external batch runner.
- `harfbuzz.wasm` (`434 KB`) startup and CPU usage on live `workerd` must be verified on Cloudflare staging before production cutover.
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
