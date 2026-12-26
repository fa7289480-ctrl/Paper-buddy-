# Paper Buddy — Bug Fix & Remediation Report

## 1. Overview of Bugs Addressed & Fixed
During the comprehensive engineering audit and Cloudflare migration hardening, several critical and moderate bugs were identified and fixed in the working tree (`HEAD: 67bbcab1`):

| # | Bug / Issue Description | Affected Module | Impact | Resolution |
|---|---|---|---|---|
| 1 | Exposed personal account record & scrypt password hash in migration SQL | `cloudflare/migrations/0002_seed_existing_data.sql` | High (Security) | Deleted the sensitive file and replaced it with public-only `0002_seed_public_kb.sql` (`0` users, `0` hashes). |
| 2 | Exposed local database and seed SQL inside committed candidate ZIP | `PaperBuddy-Production-Ready-Candidate.zip` | High (Security) | Deleted stale ZIP, added `*.zip` to `.gitignore`, and excluded `data/` from final release packages. |
| 3 | Unsafe default migration script emitting private user accounts | `cloudflare/scripts/migrate-json-to-d1.ts` | High (Security) | Default exporter restricted to public KB only with automatic abort on hashes/PII; private export moved to guarded `--include-private-accounts` mode with mode `0600`. |
| 4 | Frontend contract mismatch on KB stats & question generation | `cloudflare/src/kb.ts`, `src/pages/KnowledgeBaseView.tsx` | Medium (API) | Updated Worker return types (`addedQuestions`, `discovered`, `note`, `reachable`) to match frontend expectations. |
| 5 | Missing `.json` file upload support in Worker | `cloudflare/src/files.ts` | Low (Parity) | Added `.json` (`application/json`) extension and MIME parsing to match Express `server.ts`. |
| 6 | Unhandled client disconnects during AI streaming | `cloudflare/src/ai.ts`, `cloudflare/src/index.ts` | Medium (Reliability) | Propagated `AbortSignal` (`c.req.raw.signal`) to `createWorkersAiSseStream()` to stop reading AI chunks immediately on client disconnect. |
| 7 | Dropped attachment context on chat regenerate/edit | `cloudflare/src/index.ts` | Medium (AI Feature) | Fixed `POST /api/chat/regenerate` and `/api/chat/edit` to reload owned attached files from `attachments_json` in D1. |
| 8 | Missing school logo embedding in PDF generator | `cloudflare/src/pdf.ts` | Low (Branding) | Added validated PNG/JPEG `schoolLogoDataUrl` embedding inside the PDF masthead box (with 3.2 MB data-URL / 2.2 MB decoded byte caps). |
| 9 | Potential SQL schema mismatch in backup drill script | `cloudflare/scripts/verify-d1-backup.ts` | Low (Testing) | Updated saved papers drill insert to match actual schema columns (`board`, `medium`, `payload_json`). |
| 10 | Strict block regex matching in `check-config.ts` | `cloudflare/scripts/check-config.ts` | Low (Tooling) | Fixed `extractSection` regex to capture all nested sub-blocks under `[env.staging]` and `[env.production]`. |
