# Paper Buddy key and secret management

## Inventory

The application currently has no application-level encrypted user-data format and no customer-data encryption key to rotate. D1 and R2 rely on Cloudflare-managed encryption at rest. Passwords are stored as scrypt hashes; reset tokens and Cloudflare bearer sessions are stored as hashes. Neither is reversible encryption.

Secrets and signing material currently used or reserved by the application:

| Secret | Purpose | Owner and location | Rotation impact |
|---|---|---|---|
| `SESSION_SECRET` | HMAC signing for the Node adapter's session tokens | Node deployment operator; environment secret | Invalidates Node sessions; users must sign in again |
| `GEMINI_API_KEY` | Google Gemini requests from the Node adapter | Google Cloud project owner; deployment secret | Replace at provider and deployment; no user data is encrypted with it |
| `RESEND_API_KEY` | Password-reset email delivery | Resend account owner; Cloudflare Worker secret | Replace at provider and deployment; test reset delivery |
| `MALWARE_SCANNER_TOKEN` | Worker-to-scanner service authentication | Paper Buddy Cloudflare account owner; Worker and isolated scanner secrets | Coordinate both sides, verify health, then revoke the old token |
| `TURNSTILE_SECRET_KEY` | Server-side Turnstile verification, when enabled | Cloudflare account owner; Worker secret | Replace alongside the public site key and verify protected flows |

The Turnstile and malware-scanner entries are configuration requirements for the planned integrations; they are not currently provisioned. Do not copy secret values into this document, source control, logs, or chat.

## Ownership and access

- Production secrets belong in Cloudflare Worker secrets or the production runtime's secret manager, not `[vars]`, `.env.example`, or committed files.
- Staging must use distinct provider credentials and scanner bindings from production.
- Limit secret read/write access to the named Cloudflare account owner and designated deployment operators. Assign an individual recovery owner before launch.
- Local `.env` files are developer-only and must remain untracked.

## Rotation and recovery

1. Identify the secret's consumers and verify the corresponding staging configuration first.
2. Create and validate the replacement at its provider; never overwrite the only working credential before a recovery path exists.
3. Update all dependent environments, deploy to staging, and test the relevant flow.
4. Update production only after explicit release approval; confirm the new credential works, then revoke the old one.
5. For `SESSION_SECRET`, schedule a user re-authentication because existing Node sessions will no longer validate.
6. No application encryption key versioning or data re-encryption is applicable until an actual application-encrypted data format exists. If one is introduced, add a version field and a tested old-key read/new-key write migration before rotating.

## Historical exposure

The repository's GitHub secret-scanning feature was disabled at audit time. The local Gitleaks scan found two rule matches in the current tree and the same two matches in commit history: a static localStorage namespace and a LinkedIn client-ID-shaped value in seeded educational content. They were reviewed as non-secret patterns and are narrowly allowlisted by file, rule, line, and (for history) commit in `.gitleaksignore`; the client-ID-shaped value was not verified against a LinkedIn account. The scan found no confirmed API key, password, or private credential. Run `scripts/scan-secrets.ps1` locally and require the Secret Scanning workflow on pull requests. A clean current-tree scan does not prove that a secret was never present in past commits. Any historical credential finding must be revoked at its provider; removing a value from a later commit does not revoke it.
