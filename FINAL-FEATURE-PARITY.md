# Paper Buddy — API Route & Feature Parity Matrix

Verified automatically by `cloudflare/tests/run-all.ts` and duplicate-route check:
- **Original Express `/api/*` routes in `server.ts`**: **60**
- **Matched in `cloudflare/src/index.ts`**: **60 / 60 (100%)**
- **Extra D1 sync & security routes added**: **9**
- **Total unique Worker routes**: **69 (0 duplicates)**
- **HTTP `501` placeholders**: **0**

## 1. System & Health (2 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| GET | `/api/health` | Runtime, Workers AI binding, HarfBuzz PDF engine, Resend email status | Parity |
| GET | `/api/models` | Cloudflare Workers AI model catalog (`glm-4.7-flash`, `llama-3.3-70b`, `flux-1-schnell`) | Parity |

## 2. Authentication & Account (8 original + 1 extra)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| POST | `/api/auth/signup` | D1 user + settings batch create, scrypt hash, `pbs_` revocable session | Parity |
| POST | `/api/auth/login` | Exact Node-compatible scrypt verification, D1 revocable session | Parity |
| POST | `/api/auth/logout` | Revokes bearer token in D1 `sessions` table | Enhanced |
| POST | `/api/auth/logout-all` | Revokes all active sessions for current user in D1 | **New** |
| GET | `/api/auth/me` | Validates SHA-256 session hash, expiry & revocation in D1 | Parity |
| POST | `/api/auth/forgot-password` | Identical anti-enumeration response; single-use expiring token; optional Resend email | Parity |
| POST | `/api/auth/reset-password` | Atomic single-use consume, updates password hash, revokes all active sessions | Enhanced |
| PATCH | `/api/auth/profile` | Name & verified password change (revokes old sessions on password change) | Parity |
| DELETE | `/api/auth/account` | Deletes owned R2 files/images + cascading D1 user deletion (verified by Test #21) | Parity |

## 3. Settings, Usage & Data Export (4 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| GET | `/api/settings` | D1 `user_settings` | Parity |
| PATCH | `/api/settings` | D1 upsert with enum & model validation | Parity |
| GET | `/api/usage` | Aggregated D1 `usage_records` + entity counts | Parity |
| GET | `/api/export` | Full downloadable JSON export of owned data | Parity |

## 4. Conversations & Sharing (10 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| GET | `/api/conversations` | Owner-scoped list with search (`?q=`) | Parity |
| POST | `/api/conversations` | Creates conversation in D1 | Parity |
| GET | `/api/conversations/:id` | Owner-scoped conversation + messages | Parity |
| PATCH | `/api/conversations/:id` | Owner-scoped title/pin/model update | Parity |
| DELETE | `/api/conversations/:id` | Owner-scoped delete (cascades messages) | Parity |
| DELETE | `/api/conversations` | Clears all conversations for current user | Parity |
| POST | `/api/conversations/:id/share` | Generates/returns `share_token` | Parity |
| DELETE | `/api/conversations/:id/share` | Revokes `share_token` | Parity |
| POST | `/api/conversations/:id/branch` | Clones history up to `messageId` in D1 batch | Parity |
| GET | `/api/shared/:token` | Public read-only shared view | Parity |

## 5. File Uploads & Pure-JS Extraction (4 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| GET | `/api/files` | Owner-scoped metadata list (never exposes R2 key or raw text dump) | Parity |
| POST | `/api/files/upload` | 15 MB limit, MIME + magic bytes, pure-JS `fflate` extraction (PDF/DOCX/XLSX/TXT/CSV/**JSON**), R2 storage | Parity |
| GET | `/api/files/:id/content` | Owner-checked + `assertR2KeyOwnership` streamed R2 download | Parity |
| DELETE | `/api/files/:id` | Owner-checked R2 + D1 delete | Parity |

## 6. AI Streaming Chat (3 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| POST | `/api/chat/stream` | Workers AI SSE (`meta`/`delta`/`done`/`error`), `AbortSignal` disconnect stop, KB context grounding, attached docs | Parity |
| POST | `/api/chat/regenerate` | Owner-scoped truncate + **reloads owned attachments from `attachments_json`** + fresh Workers AI SSE turn | Parity |
| POST | `/api/chat/edit` | Owner-scoped user message edit + truncate + **reloads owned attachments from `attachments_json`** + fresh Workers AI SSE turn | Parity |

## 7. Image Studio (4 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| GET | `/api/images` | Owner-scoped metadata list | Parity |
| POST | `/api/images/generate` | Workers AI `@cf/black-forest-labs/flux-1-schnell` → R2; honest `502` if unavailable | Parity |
| GET | `/api/images/:id/file` | Owner-checked + `assertR2KeyOwnership` streamed R2 image | Parity |
| DELETE | `/api/images/:id` | Owner-checked R2 + D1 delete | Parity |

## 8. Exam Papers AI & Optional D1 Sync (2 original + 8 new sync routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| POST | `/api/papers/generate` | D1 PCTB Knowledge Base retrieval + Workers AI gap fill | Parity |
| POST | `/api/papers/enhance-question` | Workers AI regenerate / answer_key / classify JSON modes | Parity |
| GET / POST / DELETE | `/api/papers` (`/:id`) | Owner-scoped saved papers D1 sync | **New** |
| GET / POST / DELETE | `/api/question-bank` (`/:id`) | Owner-scoped question bank D1 sync | **New** |
| GET / PUT | `/api/school-settings` | Owner-scoped school branding D1 sync | **New** |

## 9. PCTB Knowledge Base (22 routes)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| GET | `/api/kb/stats` | Real SQL aggregations across books/chapters/questions/answers | Parity |
| GET | `/api/kb/availability` | Class/subject/book/chapter readiness for Paper Generator | Parity |
| GET | `/api/kb/books` | Multi-filter catalog query | Parity |
| GET | `/api/kb/books/:id` | Book details + chapters | Parity |
| GET | `/api/kb/books/:id/chapters` | Ordered chapter list | Parity |
| GET | `/api/kb/books/:id/pages` | Extracted pages (`?needsReview=true` filter) | Parity |
| GET | `/api/kb/questions` | Filtered questions + mapped separate answers | Parity |
| GET | `/api/kb/answers/:questionId` | Separate answer repository lookup | Parity |
| GET | `/api/kb/jobs` | Import job history & running status | Parity |
| POST | `/api/kb/catalog/scan` | Admin-only live Archive.org / SSRF-guarded scan (returns `{ discovered, note, reachable }`) | Parity |
| POST | `/api/kb/catalog/import-html` | Admin-only pure-JS HTML parser (returns `{ discovered, added, updated, discoveredCount, books }`) | Parity |
| POST | `/api/kb/books/add-url` | Admin-only SSRF-guarded manual PDF URL registration | Parity |
| POST | `/api/kb/books/upload-pdf` | Admin-only magic-byte verified PDF upload to R2 (25 MB cap) | Parity |
| POST | `/api/kb/import/start` | Admin-only inline batch extraction (5 books/call for Worker limits) | Parity |
| POST | `/api/kb/import/resume` | Admin-only resumes next pending book | Parity |
| POST | `/api/kb/import/pause` | Admin-only marks running jobs paused | Parity |
| POST | `/api/kb/import/retry-failed` | Admin-only retries next failed book | Parity |
| POST | `/api/kb/books/:id/reprocess` | Admin-only reprocesses single book via R2/fetch + pure-JS extractor | Parity |
| POST | `/api/kb/books/:id/generate-ai-questions` | Admin-only Workers AI JSON generator (returns `{ addedQuestions, generatedCount, questions }`) | Parity |
| POST | `/api/kb/books/:id/approve` | Admin-only bulk verifies book, questions & answers | Parity |
| PATCH | `/api/kb/questions/:id` | Admin-only question & answer editor | Parity |
| PATCH | `/api/kb/pages/:bookId/:pageNum` | Admin-only OCR text correction | Parity |

## 10. Vector PDF Export (1 route)
| Method | Path | Worker Implementation | Status |
|---|---|---|---|
| POST | `/api/export/pdf` | `pdf-lib` (`1.17.1`) + `harfbuzzjs` (`1.6.4` WASM) + `bidi-js` (`1.1.0`) A4 Nastaliq Urdu & English PDF with **PNG/JPEG school logo embedding** and input bounds checks (`sections <= 30`, `questions <= 150`, logo `<= 3.2 MB` data URL) | Upgraded (No Chromium) |

## Known Limitations / Differences
- **Pure-JS PDF text extraction** handles uncompressed and FlateDecode text streams cleanly; scanned/image-only PDFs return an honest `empty` status directing users to OCR ingestion.
- **Inline Worker KB import** processes up to 5 PDFs per request (25 MB ceiling) to respect Cloudflare Workers execution time/memory limits. Large imports should use Cloudflare Queues or an external batch runner writing to D1/R2.
- **Client-side DOCX export** remains intact and was independently verified via `fflate` OOXML archive inspection (`word/document.xml`, Urdu text, `Noto Nastaliq Urdu` font).
- **Live `workerd` HarfBuzz WASM check** remains pending until staging deployment (see `DEPLOYMENT-GUIDE.md`).
