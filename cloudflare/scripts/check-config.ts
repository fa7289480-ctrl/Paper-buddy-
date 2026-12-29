/**
 * Pre-flight deployment config & artifact checker for Paper Buddy Cloudflare Worker.
 *
 * Usage:
 *   npx tsx cloudflare/scripts/check-config.ts              # structural + asset check
 *   npx tsx cloudflare/scripts/check-config.ts --env staging
 *   npx tsx cloudflare/scripts/check-config.ts --env production
 *
 * Exits 0 if all checks pass, or 1 when required deploy-time placeholders remain.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const envIdx = process.argv.indexOf('--env');
const targetEnv = envIdx !== -1 ? process.argv[envIdx + 1] : undefined;

// Prefer repo-root wrangler.toml (Cloudflare Git / Workers Builds); fall back to cloudflare/.
const rootToml = path.resolve(root, 'wrangler.toml');
const nestedToml = path.resolve(root, 'cloudflare/wrangler.toml');
const tomlPath = fs.existsSync(rootToml) ? rootToml : nestedToml;
const toml = fs.readFileSync(tomlPath, 'utf-8');
console.log(`Using config: ${path.relative(root, tomlPath)}`);

function extractSection(text: string, envName: string): string {
  const startMatch = text.match(new RegExp(`^\\[env\\.${envName}\\]\\s*$`, 'm'));
  if (!startMatch || startMatch.index === undefined) return '';
  const rest = text.slice(startMatch.index + startMatch[0].length);
  const nextTopEnv = rest.search(/^\[env\.(?!${envName}\.)[a-zA-Z0-9_-]+\]\s*$/m);
  return nextTopEnv === -1 ? rest : rest.slice(0, nextTopEnv);
}

function getField(section: string, key: string): string {
  const m = section.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm'));
  return m ? m[1] : '';
}

let failures = 0;
let warnings = 0;

function pass(msg: string) {
  console.log(`PASS  ${msg}`);
}
function warn(msg: string) {
  warnings++;
  console.log(`WARN  ${msg}`);
}
function fail(msg: string) {
  failures++;
  console.log(`FAIL  ${msg}`);
}

// 1. Check required env blocks exist
const staging = extractSection(toml, 'staging');
const production = extractSection(toml, 'production');
if (staging) pass('[env.staging] block present');
else fail('[env.staging] block missing from cloudflare/wrangler.toml');
if (production) pass('[env.production] block present');
else fail('[env.production] block missing from cloudflare/wrangler.toml');

// 2. Check staging vs production isolation
const stagingDb = getField(staging, 'database_id');
const prodDb = getField(production, 'database_id');
const stagingBucket = getField(staging, 'bucket_name');
const prodBucket = getField(production, 'bucket_name');

if (stagingDb && prodDb && stagingDb !== prodDb) {
  pass('staging and production use distinct D1 database_id values');
} else {
  fail('staging and production D1 database_id values must be distinct and non-empty');
}
if (stagingBucket && prodBucket && stagingBucket !== prodBucket) {
  pass('staging and production use distinct R2 bucket_name values');
} else {
  fail('staging and production R2 bucket_name values must be distinct and non-empty');
}

// 3. Check required fonts, WASM, and public KB migration
const requiredAssets = [
  'public/fonts/NotoNastaliqUrdu-Regular.ttf',
  'public/fonts/NotoNastaliqUrdu-Bold.ttf',
  'dist/fonts/NotoNastaliqUrdu-Regular.ttf',
  'dist/fonts/NotoNastaliqUrdu-Bold.ttf',
  'node_modules/harfbuzzjs/dist/harfbuzz.wasm',
  'cloudflare/migrations/0001_initial.sql',
  'cloudflare/migrations/0002_seed_public_kb.sql',
];
for (const rel of requiredAssets) {
  const full = path.resolve(root, rel);
  if (fs.existsSync(full) && fs.statSync(full).size > 0) {
    pass(`asset present: ${rel} (${fs.statSync(full).size} bytes)`);
  } else {
    fail(`asset missing or empty: ${rel}`);
  }
}

// 4. Verify public KB migration contains zero secrets/PII
const publicSeed = fs.readFileSync(path.resolve(root, 'cloudflare/migrations/0002_seed_public_kb.sql'), 'utf-8');
if (
  !/scrypt:[0-9a-f]{32}:[0-9a-f]{128}/i.test(publicSeed) &&
  !/\busr_[0-9a-f]{12,}\b/i.test(publicSeed) &&
  !/[a-zA-Z0-9._%+-]+@(gmail|yahoo|outlook|hotmail)\./i.test(publicSeed)
) {
  pass('0002_seed_public_kb.sql verified free of scrypt hashes, user IDs, and personal emails');
} else {
  fail('0002_seed_public_kb.sql contains disallowed personal/credential data!');
}

// 5. Verify no placeholder values remain for target deploy environment
if (targetEnv === 'staging' || targetEnv === 'production') {
  const section = targetEnv === 'staging' ? staging : production;
  const dbId = getField(section, 'database_id');
  const bucket = getField(section, 'bucket_name');
  const origins = getField(section, 'ALLOWED_ORIGINS');
  const emailFrom = getField(section, 'EMAIL_FROM');

  const isPlaceholderDb =
    !dbId ||
    dbId.startsWith('<YOUR_') ||
    /^0{8}-0{4}-4000-8000-0{12}$/.test(dbId) ||
    /placeholder/i.test(dbId);
  if (dbId && !isPlaceholderDb) pass(`[env.${targetEnv}] database_id configured`);
  else fail(`[env.${targetEnv}] database_id is still a placeholder (${dbId || 'empty'})`);

  const isPlaceholderBucket =
    !bucket ||
    bucket.startsWith('<YOUR_') ||
    /placeholder/i.test(bucket);
  if (bucket && !isPlaceholderBucket) pass(`[env.${targetEnv}] bucket_name configured`);
  else fail(`[env.${targetEnv}] bucket_name is still a placeholder (${bucket || 'empty'})`);

  if (origins && origins.startsWith('https://')) pass(`[env.${targetEnv}] ALLOWED_ORIGINS configured`);
  else warn(`[env.${targetEnv}] ALLOWED_ORIGINS is empty or non-HTTPS — set before public traffic`);

  if (emailFrom) pass(`[env.${targetEnv}] EMAIL_FROM configured`);
  else warn(`[env.${targetEnv}] EMAIL_FROM is empty — Resend password reset emails disabled`);
}

console.log(`\nSummary: ${failures} FAIL, ${warnings} WARN`);
if (failures > 0) process.exit(1);
