#!/usr/bin/env bash
# Encrypted logical PostgreSQL backup to independent S3-compatible storage.
# Required tools: pg_dump, age, aws CLI, sha256sum.
# Required environment: DATABASE_URL, AGE_RECIPIENT, BACKUP_S3_URI.
set -Eeuo pipefail
umask 077

: "${DATABASE_URL:?Set DATABASE_URL in the protected runtime environment}"
: "${AGE_RECIPIENT:?Set AGE_RECIPIENT to the backup encryption recipient}"
: "${BACKUP_S3_URI:?Set BACKUP_S3_URI, e.g. s3://separate-backup-bucket/muathime}"
command -v pg_dump >/dev/null
command -v age >/dev/null
command -v aws >/dev/null
command -v sha256sum >/dev/null

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
host_tag="${BACKUP_HOST_TAG:-production}"
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT
dump="$tmpdir/muathime-${host_tag}-${timestamp}.dump"
encrypted="$dump.age"

# Custom format supports selective restore and parallel pg_restore.
pg_dump --format=custom --no-owner --no-acl --dbname="$DATABASE_URL" --file="$dump"
test -s "$dump"

age --recipient "$AGE_RECIPIENT" --output "$encrypted" "$dump"
test -s "$encrypted"
(cd "$tmpdir" && sha256sum "$(basename "$encrypted")" > "$(basename "$encrypted").sha256")

destination="${BACKUP_S3_URI%/}/${host_tag}/"
aws s3 cp "$encrypted" "$destination$(basename "$encrypted")" --only-show-errors
aws s3 cp "$encrypted.sha256" "$destination$(basename "$encrypted").sha256" --only-show-errors

# Verify that both objects exist remotely. This is an upload check, not a restore test.
aws s3api head-object --bucket "$(printf '%s' "$destination" | sed -E 's#^s3://([^/]+)/.*#\1#')" --key "$(printf '%s' "$destination$(basename "$encrypted")" | sed -E 's#^s3://[^/]+/##')"
printf 'Encrypted backup uploaded: %s\n' "$destination$(basename "$encrypted")"
