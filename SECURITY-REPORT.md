# Paper Buddy — Security Review & Hardening Report

## 1. Authentication & Credential Compatibility
- **Password hashing**: Uses `@noble/hashes/scrypt.js` with exact Node.js `crypto.scryptSync` parameters (`N=16384, r=8, p=1, dkLen=64`) and NFKC password normalization (`scrypt:<16-byte-hex-salt>:<64-byte-hex-derived>`). Verified bidirectionally between Node.js and Worker code (Tests #3 & #4). Zero downgrades; zero silent password changes.
- **Constant-time verification**: `timingSafeEqualBytes()` compares derived and stored byte arrays without early exit.
- **Revocable server-side sessions**: Random 256-bit `pbs_` bearer tokens generated via `crypto.getRandomValues`. **Only SHA-256 hashes** are stored in D1 (`sessions.token_hash`). Sessions expire after 7 days (expired-token `401` verified by Test #16) and are explicitly revoked on `/api/auth/logout`, `/api/auth/logout-all`, password change, and password reset.
- **Password recovery**:
  - Single-use random tokens (`password_resets.token_hash`, SHA-256 stored, 15-minute expiry).
  - Atomic D1 batch marks token used, updates password hash, and revokes all active sessions for that user.
  - Identical API responses for existing and non-existent emails (**prevents user enumeration**).
  - Raw reset tokens are **never** returned in HTTP responses.
- **Account deletion cascade**: `DELETE /api/auth/account` deletes owned R2 objects (uploads/images) and cascades D1 deletion across user records and sessions (verified by Test #21).

## 2. Authorization & Data Isolation
- Every user-owned table query (`conversations`, `messages`, `uploaded_files`, `generated_images`, `saved_papers`, `question_bank_items`, `school_settings`, `user_settings`) scopes reads/writes/deletes with `AND user_id = ?` (verified by Test #9).
- All R2 object keys are prefixed by user ID (`uploads/<userId>/<fileId>.<ext>` or `images/<userId>/<imgId>.<ext>`) and verified via `assertR2KeyOwnership()` (blocks prefix mismatch and `..` traversal).
- `POST /api/chat/regenerate` and `POST /api/chat/edit` reload attached files strictly through owner-scoped D1 lookups.
- Knowledge Base mutation routes enforce `isKbAdmin()` using `env.ADMIN_EMAILS` (non-admin `403` and admin `200` verified by Test #17).
  - **Operator Action Required**: Set `ADMIN_EMAILS` explicitly in Cloudflare Worker vars before exposing staging/production to non-admin teachers.

## 3. Transport, Input, Upload & Network Hardening
- **CORS Allowlist**: Echoes `Access-Control-Allow-Origin` **only** for same-origin or explicitly listed origins in `env.ALLOWED_ORIGINS`. Never emits `*` on authenticated responses. Disallowed `OPTIONS` preflight requests return `403` (Test #10).
- **Security Headers**: Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: DENY` on every response.
- **Upload Validation**: Enforces 15 MB ceiling (25 MB for admin KB PDFs), extension/MIME allowlist (including `.json`), filename sanitization, and **magic-byte signature verification** (`%PDF-`, PNG, JPEG, GIF, WEBP, ZIP/PK for DOCX/XLSX, NUL-byte rejection for text/CSV). Corrupted DOCX archives fail cleanly (Test #18).
- **PDF Payload Bounds & Image Validation**: `POST /api/export/pdf` enforces `sections.length <= 30`, `questions.length <= 150`, and `schoolLogoDataUrl.length <= 3_200_000` (decoded bytes `<= 2.2 MB`, PNG/JPEG magic bytes verified with safe fallback if invalid).
- **Stream Resource Safety**: `createWorkersAiSseStream()` accepts `AbortSignal` (`c.req.raw.signal`) to terminate Workers AI reads when clients disconnect.
- **SSRF Protection**: `assertSafeRemoteUrlWorker()` rejects non-HTTP(S) schemes, `localhost`, `.local`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` (cloud metadata), `0.0.0.0`, and `::1`.
- **SQL Injection Prevention**: 100% parameterized D1 prepared statements (`.bind(...)`) throughout `src/auth.ts`, `src/kb.ts`, and `src/index.ts`.
- **Archive & Secret Hygiene**:
  - Zero hardcoded API keys, tokens, or private keys in source code or documentation (verified via regex scan on extracted ZIP).
  - `.env*` (except `.env.example`), `node_modules`, `.git`, `dist`, raw PDFs (`data/kb/pdfs/`), uploads (`data/uploads/`), images (`data/images/`), and temp files are excluded from `PaperBuddy-Production-Ready-Candidate.zip`.
  - **Migration data notice**: `cloudflare/migrations/0002_seed_existing_data.sql` intentionally retains the existing user's scrypt hash (`usr_47262f120408d5d7580b`) so login compatibility works on migration — keep this file out of public Git repositories. Raw hashes are never printed in reports.

## 4. Recommended Production Hardening (Before Cutover)
1. Enable **Cloudflare WAF / Rate Limiting rules** at the edge (in-memory isolate buckets inside `auth.ts` are per-isolate only).
2. Set `ALLOWED_ORIGINS` strictly to your HTTPS staging/production domain(s).
3. Set `ADMIN_EMAILS` strictly to trusted Knowledge Base administrator emails.
4. Configure `RESEND_API_KEY` + verified sender `EMAIL_FROM` via `wrangler secret put`.
5. Consider `HttpOnly; Secure; SameSite=Lax` cookie sessions as a follow-up enhancement.
6. Benchmark HarfBuzz WASM CPU time on Cloudflare Workers Paid plan before high-concurrency Urdu PDF exports.
