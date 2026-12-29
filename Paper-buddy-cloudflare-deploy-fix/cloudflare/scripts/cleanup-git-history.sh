#!/usr/bin/env bash
set -euo pipefail

# Paper Buddy — Safe Local Git History Cleanup Script
#
# - NEVER pushes to GitHub or any remote.
# - NEVER embeds or prints raw emails, user IDs, passwords, or password hashes.
# - Operates ONLY on an isolated bare/mirror clone passed as the first argument.
# - Uses `git-filter-repo` if available, otherwise falls back cleanly to
#   `git filter-branch` (stdlib Git + Python 3) so it works everywhere.
#
# Usage:
#   bash cloudflare/scripts/cleanup-git-history.sh /path/to/isolated-mirror-copy.git
#
# Prerequisite (create a permanent offline backup FIRST):
#   git clone --mirror https://github.com/fa7289480-ctrl/Paper-buddy-.git ~/paperbuddy-backup.git
#   cp -a ~/paperbuddy-backup.git ~/paperbuddy-rewrite-work.git
#   bash cloudflare/scripts/cleanup-git-history.sh ~/paperbuddy-rewrite-work.git

TARGET_REPO="${1:-}"
EXPOSED_COMMIT="${2:-e23ad854367592701c845189510866325e943e5f}"

if [[ -z "$TARGET_REPO" ]]; then
  echo "Usage: $0 <path-to-isolated-bare-mirror-copy.git> [exposed-commit-sha]" >&2
  exit 1
fi

if [[ ! -d "$TARGET_REPO" ]]; then
  echo "Error: repository directory not found: $TARGET_REPO" >&2
  exit 1
fi

IS_BARE="$(git -C "$TARGET_REPO" rev-parse --is-bare-repository)"
if [[ "$IS_BARE" != "true" ]]; then
  echo "Error: target must be a bare mirror copy (git clone --mirror ...), never your live working repo." >&2
  exit 1
fi

if ! git -C "$TARGET_REPO" cat-file -e "${EXPOSED_COMMIT}^{commit}" 2>/dev/null; then
  echo "Info: exposed commit ${EXPOSED_COMMIT} not found in $TARGET_REPO; running verification scan only."
fi

TMP_WORK="$(mktemp -d -t pb-history-scrub-XXXXXX)"
trap 'rm -rf "$TMP_WORK"' EXIT
chmod 700 "$TMP_WORK"

TOKENS_FILE="$TMP_WORK/tokens.json"
chmod 600 "$TOKENS_FILE" 2>/dev/null || true

# Step 1: Extract exposed tokens dynamically from EXPOSED_COMMIT in memory (mode 0600 temp file, never printed)
python3 - "$TARGET_REPO" "$EXPOSED_COMMIT" "$TOKENS_FILE" <<'PY'
import json, os, re, subprocess, sys

repo, commit, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
hashes, emails, uids = set(), set(), set()

def try_show(spec):
    r = subprocess.run(["git", "-C", repo, "show", spec], capture_output=True)
    return r.stdout if r.returncode == 0 else b""

seed = try_show(f"{commit}:cloudflare/migrations/0002_seed_existing_data.sql")
hashes.update(m.decode() for m in re.findall(rb"scrypt:[0-9a-f]{16,}:[0-9a-f]{32,}", seed))
emails.update(m.decode() for m in re.findall(rb"[A-Za-z0-9._%+-]+@gmail\.com", seed))
uids.update(m.decode() for m in re.findall(rb"usr_[A-Za-z0-9_-]{8,}", seed))

text_files = [
    "DEPLOYMENT-GUIDE.md",
    "FINAL-HANDOVER.md",
    "FINAL-TEST-REPORT.md",
    "NEXT-STEPS.md",
    "SECURITY-REPORT.md",
    "cloudflare/tests/run-all.ts",
]
for path in text_files:
    blob = try_show(f"{commit}:{path}")
    emails.update(m.decode() for m in re.findall(rb"[A-Za-z0-9._%+-]+@gmail\.com", blob))
    uids.update(m.decode() for m in re.findall(rb"usr_[A-Za-z0-9_-]{8,}", blob))

data = {
    "hashes": sorted(hashes),
    "emails": sorted(emails),
    "uids": sorted(uids),
    "remove_paths": [
        "cloudflare/migrations/0002_seed_existing_data.sql",
        "PaperBuddy-Production-Ready-Candidate.zip",
        "NEXT-STEPS.md",
    ],
}
fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as f:
    json.dump(data, f)

print(f"Extracted token counts for redaction: hashes={len(hashes)} emails={len(emails)} uids={len(uids)}")
PY

echo "=== Before Rewrite ==="
git -C "$TARGET_REPO" show-ref
du -sh "$TARGET_REPO"

# Step 2: Create a clean bare working clone (never touches remote)
if command -v git-filter-repo >/dev/null 2>&1; then
  echo "Using git-filter-repo..."
  REPLACE_FILE="$TMP_WORK/replace-text.txt"
  python3 - "$TOKENS_FILE" "$REPLACE_FILE" <<'PY'
import json, os, sys
d = json.load(open(sys.argv[1]))
lines = []
for h in d["hashes"]:
    lines.append(f"literal:{h}==>[REDACTED_SCRYPT_HASH]")
for e in d["emails"]:
    lines.append(f"literal:{e}==>[REDACTED_EMAIL]")
for u in d["uids"]:
    lines.append(f"literal:{u}==>[REDACTED_USER_ID]")
fd = os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")
PY
  git -C "$TARGET_REPO" filter-repo --force \
    --invert-paths \
    --path "cloudflare/migrations/0002_seed_existing_data.sql" \
    --path "PaperBuddy-Production-Ready-Candidate.zip" \
    --path "NEXT-STEPS.md" \
    --replace-text "$REPLACE_FILE"
else
  echo "git-filter-repo not installed; using stdlib git filter-branch + python3 index rewrite..."
  FILTER_SCRIPT="$TMP_WORK/rewrite-index.py"
  cat > "$FILTER_SCRIPT" <<'PY'
import json, os, subprocess, sys

tokens_path = os.environ["PB_TOKENS_FILE"]
cfg = json.load(open(tokens_path))
remove_set = set(cfg["remove_paths"])
replacements = (
    [(h.encode(), b"[REDACTED_SCRYPT_HASH]") for h in cfg["hashes"]]
    + [(e.encode(), b"[REDACTED_EMAIL]") for e in cfg["emails"]]
    + [(u.encode(), b"[REDACTED_USER_ID]") for u in cfg["uids"]]
)

# Read staged index entries
ls_out = subprocess.check_output(["git", "ls-files", "--stage", "-z"]).decode("utf-8", errors="surrogateescape")
if not ls_out:
    sys.exit(0)

to_remove = []
to_update = []
for rec in ls_out.split("\0"):
    if not rec:
        continue
    meta, path = rec.split("\t", 1)
    mode, sha, stage = meta.split()
    if path in remove_set:
        to_remove.append(path)
        continue
    if path.endswith((".md", ".ts", ".tsx", ".js", ".mjs", ".json", ".sql", ".toml", ".txt", ".sh", ".yml", ".yaml")):
        blob = subprocess.check_output(["git", "cat-file", "-p", sha])
        new_blob = blob
        for old, new in replacements:
            if old in new_blob:
                new_blob = new_blob.replace(old, new)
        if new_blob != blob:
            p = subprocess.run(["git", "hash-object", "-w", "--stdin"], input=new_blob, capture_output=True, check=True)
            new_sha = p.stdout.decode().strip()
            to_update.append((mode, new_sha, path))

if to_remove:
    subprocess.run(["git", "update-index", "--force-remove", "--", *to_remove], check=True)
for mode, new_sha, path in to_update:
    subprocess.run(["git", "update-index", "--cacheinfo", f"{mode},{new_sha},{path}"], check=True)
PY
  FILTER_BRANCH_SQUELCH_WARNING=1 PB_TOKENS_FILE="$TOKENS_FILE" \
    git -C "$TARGET_REPO" filter-branch --force \
      --index-filter "python3 '$FILTER_SCRIPT'" \
      --prune-empty --tag-name-filter cat -- --all
  # Remove original backup refs created by filter-branch
  git -C "$TARGET_REPO" for-each-ref --format='delete %(refname)' refs/original | git -C "$TARGET_REPO" update-ref --stdin || true
fi

# Step 3: Expire reflogs and aggressively prune unreachable objects
git -C "$TARGET_REPO" reflog expire --expire=now --all
git -C "$TARGET_REPO" gc --prune=now --aggressive
git -C "$TARGET_REPO" fsck --full

# Step 4: Exhaustively verify ZERO exposed files or tokens remain in ANY reachable commit
python3 - "$TARGET_REPO" "$TOKENS_FILE" <<'PY'
import json, subprocess, sys

repo, tokens_path = sys.argv[1], sys.argv[2]
cfg = json.load(open(tokens_path))
tokens = [t.encode() for t in cfg["hashes"] + cfg["emails"] + cfg["uids"]]
remove_set = set(cfg["remove_paths"])

commits = subprocess.check_output(["git", "-C", repo, "rev-list", "--all"]).decode().splitlines()
bad_paths = 0
bad_tokens = 0
seen_blobs = set()

for c in commits:
    entries = subprocess.check_output(["git", "-C", repo, "ls-tree", "-r", c]).decode(errors="replace").splitlines()
    for line in entries:
        meta, path = line.split("\t", 1)
        _, typ, sha = meta.split()
        if path in remove_set:
            print(f"FAIL: forbidden path remains in {c[:8]}: {path}")
            bad_paths += 1
        if typ == "blob" and sha not in seen_blobs:
            seen_blobs.add(sha)
            blob = subprocess.check_output(["git", "-C", repo, "cat-file", "-p", sha])
            for tok in tokens:
                if tok in blob:
                    print(f"FAIL: exposed token remains in {c[:8]}:{path}")
                    bad_tokens += 1

print(f"Verification across {len(commits)} reachable commits ({len(seen_blobs)} unique blobs): bad_paths={bad_paths} bad_tokens={bad_tokens}")
if bad_paths > 0 or bad_tokens > 0:
    sys.exit(1)
PY

echo "=== After Rewrite ==="
git -C "$TARGET_REPO" show-ref
git -C "$TARGET_REPO" log --all --oneline --decorate
du -sh "$TARGET_REPO"
echo ""
echo "PASS: Rewritten mirror is CLEAN. NO changes were pushed to GitHub."
echo "ONLY AFTER explicit owner approval and offline backup verification, force-push manually:"
echo "  git -C \"$TARGET_REPO\" push --force --all origin"
echo "  git -C \"$TARGET_REPO\" push --force --tags origin"
