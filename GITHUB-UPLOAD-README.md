# Paper Buddy — Corrective Branch and Cloudflare Deploy Guide

## Package contents

The source ZIP is a clean export of the complete repository at the corrective branch. The repository history is preserved in the Git branch and patch; the ZIP itself does not contain `.git`.

| Item | Value |
|------|--------|
| **Base branch** | `fix/cloudflare-workers-deploy` |
| **Corrective branch** | `fix/cloudflare-workers-deploy-corrective` |
| **Base commit** | `8cadb403070e71519a8e4dce6c7bdcb689600d5e` |
| **Remote** | https://github.com/fa7289480-ctrl/Paper-buddy-.git |

The corrective branch is local and has not been pushed. No deployment was performed.

## What was wrong

Cloudflare detected framework **Hono** and failed with:

`The detected framework ("Hono") cannot be automatically configured.`

Vite build succeeded; deploy failed. Paper Buddy is a **hybrid** app (Vite SPA + Hono Worker + D1/R2/AI), not a stock Hono preset project.

## What this fix does

1. Moves the application out of the nested `Paper-buddy-cloudflare-deploy-fix/` directory to the Git root.
2. Uses one root `wrangler.toml` for the Hono Worker, `dist/` assets, D1, R2, and Workers AI.
3. Adds deployment preflight checks that refuse placeholder resources and unsafe environment settings.
4. Fixes session persistence, token hashing/revocation, affected callers/tests, and `BookEntry` typing.
5. Reconciles Bun/npm locks and records the unresolved signup-to-admin security finding.

## Manual GitHub upload / push (no token paste required)

### Option 1 — GitHub web UI (no local Git expertise)

1. Open https://github.com/fa7289480-ctrl/Paper-buddy-
2. Click **Add file → Upload files**
3. Prefer Option 2 or 3 below for a proper branch (web UI uploads to one branch only and is awkward for full trees).

### Option 2 — Push this corrective branch and open a PR

```bash
git fetch origin
git switch fix/cloudflare-workers-deploy-corrective
git push -u origin fix/cloudflare-workers-deploy-corrective
gh pr create --base fix/cloudflare-workers-deploy --head fix/cloudflare-workers-deploy-corrective
```

### Option 3 — Apply the supplied patch to the base branch

```bash
git clone https://github.com/fa7289480-ctrl/Paper-buddy-.git
cd Paper-buddy-
git fetch origin
git switch -c fix/cloudflare-workers-deploy-corrective origin/fix/cloudflare-workers-deploy
git apply --index paper-buddy-corrective.patch
git commit -m "fix: correct root layout, auth sessions, and Cloudflare deploy"
git push -u origin fix/cloudflare-workers-deploy-corrective
gh pr create --base fix/cloudflare-workers-deploy --head fix/cloudflare-workers-deploy-corrective
```

## Cloudflare dashboard (after branch is on GitHub)

| Setting | Value |
|---------|--------|
| Framework preset | **None** (not Hono) |
| Build command | `bun install --frozen-lockfile && bun run build && bun run cf:check:staging` |
| Deploy command | `bun run deploy:staging` |
| Root directory | `/` |
| Config | `wrangler.toml` (repository root) |

Use root directory `/`, Framework preset **None**, build command `bun install --frozen-lockfile && bun run build && bun run cf:check:staging`, and deploy command `bun run deploy:staging`. Replace staging D1 `database_id` and R2 `bucket_name` and set exact HTTPS `ALLOWED_ORIGINS` in root `wrangler.toml`; the deploy script fails closed until those values are valid. Do not configure `ADMIN_EMAILS`; provision admin roles only through a trusted operator using persisted D1 roles after independently verifying account ownership. Set secrets with `wrangler secret put RESEND_API_KEY`.

## Local verification

- `bun install --frozen-lockfile` — PASS
- `bun run lint` — PASS
- `bun run build` — PASS (Vite reports a large DOCX export chunk)
- `bun run test` — 4/4 PASS
- `bun run test:server-auth` — 1/1 PASS
- `bun run cf:test` — 22/22 PASS
- `bun run cf:check` — 0 FAIL / 0 WARN
- `bun run cf:dry-run` — PASS (local bindings; no deploy)
- Staging and production preflights — correctly blocked by placeholder IDs/buckets and missing HTTPS origins

**No GitHub push or live Cloudflare deployment was performed.**

## Changed files

The complete rename-aware changed-file list and patch are supplied as separate deliverables.

## Excluded from this ZIP (on purpose)

- `node_modules/`
- `dist/`
- `.wrangler*` / dry-run output
- `.env` (only `.env.example` may remain)
- Git objects / `.git` (clean source export)
- Secrets

Install deps after extract: `bun install --frozen-lockfile` or `npm install --legacy-peer-deps`.
