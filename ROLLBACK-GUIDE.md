# Paper Buddy — Rollback & Recovery Guide

## 1. Instant Worker Code Rollback (< 1 minute)
If a newly deployed Worker version shows errors, high latency, or WASM/PDF issues:
```bash
# List recent deployments for production (or --env staging)
npx wrangler deployments list --env production --config cloudflare/wrangler.toml

# Roll back immediately to the last known-good version ID
npx wrangler rollback <PREVIOUS_VERSION_ID> --env production --config cloudflare/wrangler.toml
```

## 2. Origin / Traffic Fallback (Express + Vite Server)
The original Express + Vite application (`server.ts`, port `3000`) and local data (`data/paperbuddy-db.json`, `data/kb/*`) remain completely untouched. If Cloudflare staging/production encounters a platform-level blocker:
- Keep DNS/traffic pointed to your existing Express + Vite host (or revert the Cloudflare custom domain route).
- No local JSON files are modified by Cloudflare deployments.

## 3. D1 Database Backup & Recovery
### Always Backup Before Production Migration or Cutover
```bash
npx wrangler d1 export paperbuddy-db-production --remote --output backup-prod-$(date +%Y%m%d-%H%M).sql
chmod 600 backup-prod-*.sql
```
*(Never commit `backup-*.sql` files to Git; `.gitignore` blocks them automatically.)*

### Verify Backup Integrity Locally (Before Trusting a Backup)
```bash
npx tsx cloudflare/scripts/verify-d1-backup.ts
```
Verified locally: exports all 19 tables with `0600` permissions, restores into a fresh SQLite DB with exact row-count parity, and confirms `0001_initial.sql` + `0002_seed_public_kb.sql` are 100% idempotent (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`).

### Emergency D1 Restore
1. Prefer Cloudflare D1 **Time Travel** (point-in-time restore) when available:
   ```bash
   npx wrangler d1 time-travel info paperbuddy-db-production --config cloudflare/wrangler.toml
   npx wrangler d1 time-travel restore paperbuddy-db-production --timestamp=<ISO_TIMESTAMP> --config cloudflare/wrangler.toml
   ```
2. Or restore from your verified SQL export into a fresh recovery database before swapping the `database_id`:
   ```bash
   npx wrangler d1 create paperbuddy-db-recovery
   npx wrangler d1 execute paperbuddy-db-recovery --remote --file=backup-prod-YYYYMMDD-HHMM.sql --config cloudflare/wrangler.toml
   ```
3. Never run destructive `DROP TABLE` scripts during rollback.

## 4. R2 Recovery Notes
- Uploaded user files (`uploads/<userId>/...`), generated images (`images/<userId>/...`), and Nastaliq fonts (`fonts/...`) live in R2.
- If a font object is missing from R2, the Worker automatically falls back to `ASSETS` `/fonts/*.ttf` bundled inside `dist/`.
- Verify bucket separation (`paperbuddy-storage-staging` vs `paperbuddy-storage-production`) via `npx tsx cloudflare/scripts/check-config.ts`.
