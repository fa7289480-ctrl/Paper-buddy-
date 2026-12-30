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

const rootToml = path.resolve(root, 'wrangler.toml');
const toml = fs.readFileSync(rootToml, 'utf-8');
console.log(`Using config: ${path.relative(root, rootToml)}`);

function extractSection(text: string, envName: string): string {
  const startMatch = text.match(new RegExp(`^\\[env\\.${envName}\\]\\s*$`, 'm'));
  if (!startMatch || startMatch.index === undefined) return '';
  const rest = text.slice(startMatch.index + startMatch[0].length);
  const nextTopEnv = rest.search(/^\[env\.[a-zA-Z0-9_-]+\]\s*$/m);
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

// 1. Verify the canonical Worker/asset bindings used by Workers Builds.
if (/^main\s*=\s*"cloudflare\/src\/index\.ts"\s*$/m.test(toml)) {
  pass('root Wrangler config uses cloudflare/src/index.ts as the Worker entry');
} else {
  fail('root Wrangler config must use cloudflare/src/index.ts as the Worker entry');
}
const assetsSection = toml.split(/^\[assets\]\s*$/m)[1]?.split(/^\[[^\]]+\]\s*$/m, 1)[0] ?? '';
if (/^directory\s*=\s*"dist"\s*$/m.test(assetsSection) &&
    /^not_found_handling\s*=\s*"single-page-application"\s*$/m.test(assetsSection)) {
  pass('static assets use dist with SPA fallback');
} else {
  fail('static assets must use dist with single-page-application fallback');
}
if (/^\[ai\]\s*$(?:\r?\n(?!\[)[^\r\n]*)*^binding\s*=\s*"AI"\s*$/m.test(toml)) {
  pass('Workers AI binding is configured');
} else {
  fail('Workers AI binding must be named AI');
}
const defaultSection = toml.split(/^\[env\.[a-zA-Z0-9_-]+\]\s*$/m, 1)[0] ?? '';
const defaultUsesB2 = getField(defaultSection, 'STORAGE_PROVIDER').toLowerCase() === 'b2';
const defaultHasR2 = /^\[\[r2_buckets\]\]\s*$(?:\r?\n(?!\[)[^\r\n]*)*^binding\s*=\s*"STORAGE"\s*$/m.test(defaultSection);
if (/^\[\[d1_databases\]\]\s*$(?:\r?\n(?!\[)[^\r\n]*)*^binding\s*=\s*"DB"\s*$/m.test(defaultSection) &&
    (defaultHasR2 || defaultUsesB2)) {
  pass(`default D1 and object storage (${defaultUsesB2 ? 'Backblaze B2' : 'R2'}) are configured`);
} else {
  fail('default D1 binding (DB) and object storage (STORAGE R2 binding or STORAGE_PROVIDER = "b2") must be configured');
}

// 2. Check required environments exist
const staging = extractSection(toml, 'staging');
const production = extractSection(toml, 'production');
if (staging) pass('[env.staging] block present');
else fail('[env.staging] block missing from root wrangler.toml');
if (production) pass('[env.production] block present');
else fail('[env.production] block missing from root wrangler.toml');

// 3. Check staging vs production isolation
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

// 4. Check required fonts, WASM, and public KB migration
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

// 5. Verify public KB migration contains zero secrets/PII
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

// 6. Verify no placeholder values remain for target deploy environment
if (targetEnv === 'staging' || targetEnv === 'production') {
  const section = targetEnv === 'staging' ? staging : production;
  const d1Table = new RegExp(`^\\[\\[env\\.${targetEnv}\\.d1_databases\\]\\]\\s*$`, 'm').exec(section);
  const r2Table = new RegExp(`^\\[\\[env\\.${targetEnv}\\.r2_buckets\\]\\]\\s*$`, 'm').exec(section);
  const aiTable = new RegExp(`^\\[env\\.${targetEnv}\\.ai\\]\\s*$`, 'm').exec(section);
  const tableValue = (tableMatch: RegExpExecArray | null, key: string): string => {
    if (!tableMatch || tableMatch.index === undefined) return '';
    const body = section.slice(tableMatch.index + tableMatch[0].length).split(/^\[+/m, 1)[0] ?? '';
    return getField(body, key);
  };
  if (tableValue(d1Table, 'binding') === 'DB' &&
      tableValue(d1Table, 'migrations_dir') === 'cloudflare/migrations') {
    pass(`[env.${targetEnv}] D1 binding and migrations directory configured`);
  } else {
    fail(`[env.${targetEnv}] D1 binding must be DB with cloudflare/migrations`);
  }
  const envUsesB2 = getField(section, 'STORAGE_PROVIDER').toLowerCase() === 'b2';
  if (tableValue(r2Table, 'binding') === 'STORAGE') {
    pass(`[env.${targetEnv}] R2 binding configured`);
  } else if (envUsesB2) {
    pass(`[env.${targetEnv}] Backblaze B2 storage provider configured (credentials via Worker secrets)`);
  } else {
    fail(`[env.${targetEnv}] storage must use R2 binding STORAGE or STORAGE_PROVIDER = "b2"`);
  }
  if (tableValue(aiTable, 'binding') === 'AI') {
    pass(`[env.${targetEnv}] Workers AI binding configured`);
  } else {
    fail(`[env.${targetEnv}] Workers AI binding must be named AI`);
  }

  const dbId = getField(section, 'database_id');
  const bucket = getField(section, 'bucket_name');
  const origins = getField(section, 'ALLOWED_ORIGINS');
  const emailFrom = getField(section, 'EMAIL_FROM');
  const adminEmails = getField(section, 'ADMIN_EMAILS');

  const isPlaceholderDb =
    !dbId ||
    dbId.startsWith('<YOUR_') ||
    /^0{8}-0{4}-4000-8000-0{11}[0-9a-f]$/i.test(dbId) ||
    /placeholder/i.test(dbId);
  if (dbId && !isPlaceholderDb) pass(`[env.${targetEnv}] database_id configured`);
  else fail(`[env.${targetEnv}] database_id is still a placeholder (${dbId || 'empty'})`);

  if (envUsesB2) {
    pass(`[env.${targetEnv}] using Backblaze B2 secrets (no R2 bucket_name placeholder required)`);
  } else {
    const isPlaceholderBucket =
      !bucket ||
      bucket.startsWith('<YOUR_') ||
      /placeholder/i.test(bucket);
    if (bucket && !isPlaceholderBucket) pass(`[env.${targetEnv}] bucket_name configured`);
    else fail(`[env.${targetEnv}] bucket_name is still a placeholder (${bucket || 'empty'})`);
  }

  const originList = origins.split(',').map((origin) => origin.trim());
  const validOrigins = originList.length > 0 && originList.every((origin) => {
    if (!origin) return false;
    try {
      const parsed = new URL(origin);
      return parsed.protocol === 'https:' && parsed.origin === origin;
    } catch {
      return false;
    }
  });
  if (validOrigins && origins.trim()) pass(`[env.${targetEnv}] ALLOWED_ORIGINS contains exact HTTPS origins`);
  else fail(`[env.${targetEnv}] ALLOWED_ORIGINS must contain exact HTTPS origins before deployment`);

  if (!adminEmails.trim()) {
    pass(`[env.${targetEnv}] admin authorization uses persisted D1 roles; no email allowlist configured`);
  } else {
    fail(`[env.${targetEnv}] ADMIN_EMAILS is unsupported; remove it and provision admins through a trusted D1 operator`);
  }

  if (emailFrom) pass(`[env.${targetEnv}] EMAIL_FROM configured`);
  else warn(`[env.${targetEnv}] EMAIL_FROM is empty — Resend password reset emails disabled`);
}

console.log(`\nSummary: ${failures} FAIL, ${warnings} WARN`);
if (failures > 0) process.exit(1);
