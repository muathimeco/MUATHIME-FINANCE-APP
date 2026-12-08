# Muathime PostgreSQL backup and restore runbook

## Backup

Run `backup-postgres.sh` from a protected backup runner with:

- `DATABASE_URL`: source PostgreSQL connection string, injected as a secret.
- `AGE_RECIPIENT`: public age encryption recipient (never a private key).
- `BACKUP_S3_URI`: bucket in a separate account/provider from production.
- Optional `BACKUP_HOST_TAG`: environment label.

The script creates a PostgreSQL custom-format dump, encrypts it before upload, uploads a SHA-256 checksum, and checks that the encrypted object exists. It does not configure a schedule, bucket immutability, lifecycle retention, WAL archiving or PITR; those must be configured with the selected provider.

## Restore drill

1. Download the encrypted dump and its checksum from the independent backup account.
2. Verify the checksum before decryption: `sha256sum -c <file>.age.sha256`.
3. Decrypt using the private age identity held by the recovery operator: `age --decrypt --identity /secure/path/backup-identity.txt --output restore.dump <file>.age`.
4. Restore into a new, isolated PostgreSQL database. Never overwrite production during a drill.
5. Example: `pg_restore --no-owner --no-acl --dbname="$RESTORE_DATABASE_URL" restore.dump`.
6. Run schema checks, tenant-isolation tests, row-count comparisons and financial reconciliation (sales, refunds, stock, cash, receivables, payables and trial balance).
7. Record the measured RPO/RTO, issues and operator sign-off.

## Required operational controls

- Store the age private identity outside the production account and restrict access to named recovery operators.
- Enable bucket versioning and immutable/Object Lock retention where supported.
- Use a separate backup IAM identity with write-only access for the runner and read access for recovery operators.
- Alert on missed backup schedules, upload failures, unexpected size changes and stale last-success timestamps.
- Perform regular restore drills. An uploaded dump is not proof of recoverability.
- Configure WAL archiving/PITR separately if the target RPO requires it.
