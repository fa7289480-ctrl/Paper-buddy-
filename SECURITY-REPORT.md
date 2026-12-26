# Paper Buddy — Security Review, Git History Audit & Remediation Report

**Reviewed Scope**: Full repository workspace, production frontend bundle (`dist/`), Cloudflare Worker bundle, dependencies (`bun.lock`), and complete Git history of `https://github.com/fa7289480-ctrl/Paper-buddy-.git` (2 commits scanned: `41a86088` and `e23ad854`).
**Public-Tree & Release-ZIP Issues Resolved**: **6**
**External Follow-Ups Remaining**: **3** (Git history rewrite approval, password rotation, indirect dependency upgrades on legacy Express server)

> No raw passwords, password hashes, API keys, tokens, or personal email addresses are printed in this report.

---

## 1. Security Summary

### Issues Resolved in Working Tree & Final Release Package
| Area | File(s) | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|
| Exposed account & password hash in migration | `cloudflare/migrations/0002_seed_existing_data.sql` | A real user record (name, email, user ID, and `scrypt` password hash) was stored inside a tracked migration SQL file. | **High** | **Fixed** (working tree & ZIP); **Needs Follow-Up** (Git history) | Deleted the file and replaced it with public-only `0002_seed_public_kb.sql` (`0` users, `0` hashes, `0` emails). |
| Exposed local DB inside committed release ZIP | `PaperBuddy-Production-Ready-Candidate.zip` | The previously committed ZIP included both `0002_seed_existing_data.sql` and `data/paperbuddy-db.json` containing the account record and hash. | **High** | **Fixed** (working tree & ZIP); **Needs Follow-Up** (Git history) | Deleted the stale archive, added `*.zip` to `.gitignore`, and excluded `data/` completely from `PaperBuddy-Final-Release.zip`. |
| Personal identifiers in docs & test files | `DEPLOYMENT-GUIDE.md`, `FINAL-HANDOVER.md`, `FINAL-TEST-REPORT.md`, `NEXT-STEPS.md`, `SECURITY-REPORT.md`, `cloudflare/tests/run-all.ts` | Reports and one test assertion referenced a real account email and user ID. | **Medium** | **Fixed** | Removed all real emails/user IDs; updated tests to validate zero PII in `0002_seed_public_kb.sql` and test private export using a synthetic runtime fixture. |
| Unsafe default seed exporter | `cloudflare/scripts/migrate-json-to-d1.ts` | Default execution exported private user rows directly into `cloudflare/migrations/`. | **High** | **Fixed** | Default mode now emits public KB data only and aborts on any detected hash/user ID/personal email. Private export requires explicit `--include-private-accounts --out <path>`, writes mode `0600`, rejects unguarded writes inside `migrations/`, and supports `--force-password-reset`. |
| Incomplete ignore rules & env template | `.gitignore`, `.env.example` | Missing ignores for `.env.*`, archives, SQLite DBs, keys, backups, `.wrangler/`, and private migrations; `.env.example` lacked Cloudflare optional vars. | **Medium** | **Fixed** | Hardened `.gitignore` and documented all optional env placeholders (empty) in `.env.example`. |
| Indirect dependency advisories (`bun audit`) | `package.json` / `bun.lock` (`cheerio`, `exceljs`) | `bun audit` reported **12 advisories (4 high, 8 moderate)** inside transitive dependencies (`css-what`, `domutils`, `parse5`, `unzipper`, `uuid`) used only by the legacy Node Express server (`server/kbImporter.ts`, `server/files.ts`). | **Medium** | **Needs Follow-Up** | Confirmed **not bundled** into the Cloudflare Worker (`fflate` is used instead) and `server/files.ts` reads `.xlsx` into memory without writing zip paths to disk. Kept `package.json` untouched to avoid breaking the Express app; recommend migrating `server/files.ts` to `fflate` and upgrading `cheerio` when scheduled. |

### Git History Findings (Read-Only Scan — Nothing Force-Pushed)
- **Commit `41a86088`** (`Initial commit`): Contains `README.md` only; no source secrets. *(Git commit metadata records the committer's name and email.)*
- **Commit `e23ad854`** (`HEAD` on GitHub): **CONTAINS** the exposed `cloudflare/migrations/0002_seed_existing_data.sql`, `PaperBuddy-Production-Ready-Candidate.zip` (containing `0002_seed_existing_data.sql` and `data/paperbuddy-db.json`), and personal email/user ID references in docs and `cloudflare/tests/run-all.ts`.
- **Why deleting files in a new commit is NOT enough**: Anyone cloning the public repo can still read commit `e23ad854` unless Git history is rewritten (or the repository is made private / recreated cleanly).
- **Recommended Actions (Require Your Explicit Approval)**:
  1. **Immediately change the password** of the affected Paper Buddy account — and change the password on **any other site/service where that password was reused**.
  2. **Either** switch the GitHub repository to **Private**, **or** approve a Git history rewrite (e.g., `git filter-repo` removing `0002_seed_existing_data.sql`, `PaperBuddy-Production-Ready-Candidate.zip`, and redacting personal identifiers from prior commits, followed by force-push — note this breaks existing commit SHAs, forks, PRs, and local clones).
  3. Request GitHub Support cache purge if you rewrite history on a public repository, and keep in mind any existing forks/clones remain outside your control.

### Safeguards Verified
| Area | File(s) | How It's Protected |
|---|---|---|
| API Keys & Secrets | `.env.example`, `server.ts`, `cloudflare/src/env.ts` | Private keys stay server-side in environment variables/secrets; `0` real keys found in working tree, release ZIP, or production bundles. |
| Browser Session Storage | `src/lib/api.ts` | Bearer token is kept strictly in JS memory (never written to `localStorage` or `sessionStorage`). |
| Password Hashing & Sessions | `cloudflare/src/auth.ts`, `server/auth.ts` | Salted `scrypt` (`N=16384, r=8, p=1, dkLen=64`) with constant-time comparison; D1 stores only SHA-256 hashes of random 256-bit `pbs_` tokens; 7-day expiry, `/api/auth/logout`, `/api/auth/logout-all`, and single-use 15-minute password-reset tokens with anti-enumeration responses. |
| Authorization & Data Isolation | `cloudflare/src/index.ts`, `cloudflare/src/kb.ts` | Every user-owned SQL query scopes by `user_id = ?`; R2 keys are user-prefixed and checked via `assertR2KeyOwnership()`; KB admin writes enforce `ADMIN_EMAILS`. |
| SQL & XSS Safety | `cloudflare/src/*`, `src/*` | 100% parameterized prepared statements (`.bind(...)`); `0` occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function`. |
| Upload, PDF & Network Hardening | `cloudflare/src/files.ts`, `cloudflare/src/pdf.ts`, `cloudflare/src/kb.ts` | Size ceilings (15 MB uploads, 25 MB KB PDFs), MIME + magic-byte checks (including `.json`), safe PDF bounds (`sections <= 30`, `questions <= 150`, logo data URL `<= 3.2 MB`), outbound URL validation blocking loopback/private/link-local addresses, strict CORS allowlist, and `X-Content-Type-Options` / `Referrer-Policy` headers. |
| Bundle & Archive Hygiene | `dist/`, `PaperBuddy-Final-Release.zip` | Worker bundle (`1.2 MB`) has `0` `node:*` imports and `0` secrets. Release ZIP excludes `data/`, `.env*` secrets, `node_modules/`, and `dist/`. *(Open-source `@license` headers inside `dist/assets/index-*.js` contain third-party author emails, verified not to match user accounts.)* |

---

## 2. PoC Verification

### Public Migration & Release Package Data Isolation
| Field | Value |
|---|---|
| Issue Type | Exposed personal account record and password hash in migration SQL / release archive |
| Impact | High |
| Affected File | `cloudflare/scripts/migrate-json-to-d1.ts`, `cloudflare/migrations/0002_seed_public_kb.sql` |
| Test Scenario | Run default exporter (`npx tsx cloudflare/scripts/migrate-json-to-d1.ts`), run automated test #2 against `0002_seed_public_kb.sql`, run private exporter with synthetic fixture (`--include-private-accounts --force-password-reset`), and regex-scan extracted `PaperBuddy-Final-Release.zip` |

#### How It Was Fixed
Split public KB seeding from private account migration, added automated abort guardrails inside the exporter, set `0600` file permissions on private exports, deleted the sensitive SQL file and stale ZIP from the working tree, hardened `.gitignore`, and excluded `data/` from `PaperBuddy-Final-Release.zip`.

#### Step-by-Step Trace
| Step | What Happens | Outcome |
|---|---|---|
| 1 | Default exporter reads only `data/kb/*.json` and strips `verified_by` | No user table rows constructed |
| 2 | Exporter checks generated SQL against hash, user ID, and personal email regexes | Passes cleanly (`0` matches; aborts if any match appears) |
| 3 | Test #1 & #2 load `0001_initial.sql` + `0002_seed_public_kb.sql` into in-memory SQLite | `users=0`, `kb_books=146`, `kb_chapters=4`, `kb_questions=79`, `kb_answers=45`, `0` PII/hashes |
| 4 | Private exporter runs against synthetic fixture with `--out /tmp/pb-syn-private.sql --force-password-reset` | Written with `-rw-------` (`0600`), `requires_password_reset=1`, then deleted |
| 5 | Release ZIP extracted independently and scanned across all text files | `0` scrypt hashes, `0` user IDs, `0` personal emails, `0` API keys/tokens |

#### Conclusion
**Fix Verified** — Public migrations, the working tree, and `PaperBuddy-Final-Release.zip` can no longer expose personal account details or password hashes. Historical exposure in GitHub commit `e23ad854` requires your explicit approval to rewrite history or make the repo private, plus password rotation on the affected account.
