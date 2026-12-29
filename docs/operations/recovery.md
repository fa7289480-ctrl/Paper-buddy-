# Backup, restore, RTO, and RPO

## Targets

These are proposed recovery targets, not evidence of live backup configuration or a completed Cloudflare restore:

- D1 RPO: 24 hours after a verified daily backup is enabled.
- R2 user files and generated assets RPO: 24 hours after a verified daily object backup or replication policy is enabled.
- RTO: 8 hours to restore the application data plane and validate authentication, ownership, file access, and document workflows.
- Recovery owner: the Paper Buddy Cloudflare account owner, who must assign a named backup operator and a separate approver before production.

If the daily backup/replication configuration is absent or the most recent backup is older than 24 hours, the corresponding RPO target is not met. Do not claim these targets as achieved until a production-equivalent drill proves them.

## D1 schedule and retention target

1. Take a daily D1 backup/export at 00:00 UTC and retain daily copies for 30 days.
2. Keep a weekly recovery copy for 12 weeks in a separately access-controlled backup location. A copy in the same account alone does not protect against account compromise.
3. Verify the Cloudflare plan's managed backup/Time Travel capabilities and retention in the dashboard. Do not treat them as the only backup unless a restore has been tested.
4. Keep D1 migrations in source control and record the applied migration sequence with each release.

The current repository does not provision this schedule, retention, or an off-account destination.

## R2 strategy

- Enable and verify an object recovery strategy before launch (versioning or scheduled replication/backup as supported by the selected R2 configuration).
- Keep staging and production buckets separate; backup access must not grant general write access to production objects.
- Preserve object keys and metadata, and verify checksums after restore. Reconcile restored object keys against D1 metadata before making files available.
- The current repository does not configure R2 versioning, replication, or backup retention.

## Restore procedure

1. Declare an incident, identify the latest verified D1 snapshot and R2 recovery point, and record their timestamps.
2. Restore D1 into an isolated recovery/staging database first. Apply only migrations that are compatible with the restored schema.
3. Restore R2 objects into an isolated recovery bucket; validate hashes and ownership prefixes against D1.
4. Run authentication, cross-user ownership, saved-document, upload/download, and export checks.
5. Obtain approval from the recovery owner before switching production bindings.
6. Record actual RTO/RPO, discrepancies, and follow-up work; retain the incident evidence without including secret values or document contents.

## Verification

`npx tsx cloudflare/scripts/verify-d1-backup.ts` runs a local SQLite export/restore drill with synthetic records. It is not a live Cloudflare D1 or R2 restore. A staging drill using actual isolated Cloudflare resources remains required before production.
