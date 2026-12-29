# Paper Buddy — Cloudflare Workers Deploy Fix

## Package contents

This archive is a **complete source tree** of Paper Buddy with the Cloudflare Workers Git-deploy fix applied.

| Item | Value |
|------|--------|
| **Branch name** | `fix/cloudflare-workers-deploy` |
| **Commit SHA** | `9c420c3e381bd194e3cf4fe7e137eb85864c2a91` |
| **Parent (main)** | `72f7b460f815032d36867e5a1f61db6dab269b98` |
| **Remote** | https://github.com/fa7289480-ctrl/Paper-buddy-.git |

> Note: An earlier local commit was reported as `d3b9219`. That SHA never reached GitHub (no push credentials in the build environment). This package recreates the **same fix** as a new commit (`9c420c3`) on top of current `main`.

## What was wrong

Cloudflare detected framework **Hono** and failed with:

`The detected framework ("Hono") cannot be automatically configured.`

Vite build succeeded; deploy failed. Paper Buddy is a **hybrid** app (Vite SPA + Hono Worker + D1/R2/AI), not a stock Hono preset project.

## What this fix does

1. Adds **root** `wrangler.toml` so Workers Builds finds config at repo root.
2. Worker name `paper-buddy`, entry `cloudflare/src/index.ts`, assets from `dist/`.
3. Documents dashboard setting: **Framework preset = None**.
4. Repairs merge-corrupted Express/auth/files syntax on `main`.
5. Restores `ADMIN_EMAILS` RBAC; optional malware scan when unbound.

## Manual GitHub upload / push (no token paste required)

### Option 1 — GitHub web UI (no local Git expertise)

1. Open https://github.com/fa7289480-ctrl/Paper-buddy-
2. Click **Add file → Upload files**
3. Prefer Option 2 or 3 below for a proper branch (web UI uploads to one branch only and is awkward for full trees).

### Option 2 — Recommended: new branch via Git CLI on any machine

```bash
# 1) Extract this ZIP
unzip Paper-buddy-cloudflare-deploy-fix.zip
cd Paper-buddy-cloudflare-deploy-fix

# 2) Init git and commit (ZIP has no .git — intentional, clean source)
git init
git checkout -b fix/cloudflare-workers-deploy
git add .
git commit -m "fix(cloudflare): root wrangler config for Workers Git deploy"

# 3) Push to GitHub (browser login or credential helper)
git remote add origin https://github.com/fa7289480-ctrl/Paper-buddy-.git
git fetch origin
# Optional: rebase onto latest main if main moved
# git rebase origin/main
git push -u origin fix/cloudflare-workers-deploy
```

### Option 3 — Apply the included patch onto a fresh clone

```bash
git clone https://github.com/fa7289480-ctrl/Paper-buddy-.git
cd Paper-buddy-
git checkout -b fix/cloudflare-workers-deploy
git apply --index paper-buddy-deploy-fix.patch
# if apply needs whitespace help:
# git apply --reject --whitespace=fix paper-buddy-deploy-fix.patch
git add -A
git commit -m "fix(cloudflare): root wrangler config for Workers Git deploy"
git push -u origin fix/cloudflare-workers-deploy
```

Then open a Pull Request: `fix/cloudflare-workers-deploy` → `main`.

## Cloudflare dashboard (after branch is on GitHub)

| Setting | Value |
|---------|--------|
| Framework preset | **None** (not Hono) |
| Build command | `bun install --frozen-lockfile && bun run build` |
| Deploy command | `npx wrangler deploy` |
| Root directory | `/` |
| Config | `wrangler.toml` (repository root) |

Replace staging D1 `database_id` and R2 `bucket_name` in `wrangler.toml` before a real deploy. Set secrets with `wrangler secret put RESEND_API_KEY`.

## Local verification already performed in this package’s source tree

- `npx tsc -p cloudflare/tsconfig.json --noEmit` — PASS
- `npx vite build` — PASS
- `npx tsx cloudflare/tests/run-all.ts` — **22/22 PASS**
- `npx wrangler deploy --dry-run` — PASS (bindings: DB, STORAGE, AI, ASSETS)
- `npx tsx cloudflare/scripts/check-config.ts` — 0 FAIL

**GitHub push was not performed.** **Live Cloudflare deploy was not performed.**

## Files changed (vs main)

```
.gitignore
CLOUDFLARE-DEPLOY.md          (new)
wrangler.toml                 (new)
package.json
package-lock.json             (new)
cloudflare/wrangler.toml
cloudflare/scripts/check-config.ts
cloudflare/src/env.ts
cloudflare/src/index.ts
cloudflare/tests/run-all.ts
server.ts
server/auth.ts
server/files.ts
shared/malwareScan.ts
```

## Excluded from this ZIP (on purpose)

- `node_modules/`
- `dist/`
- `.wrangler*` / dry-run output
- `.env` (only `.env.example` may remain)
- Git objects / `.git` (clean source export)
- Secrets

Install deps after extract: `bun install --frozen-lockfile` or `npm install --legacy-peer-deps`.
