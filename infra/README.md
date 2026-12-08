# Muathime infrastructure

This folder contains deployment and recovery foundations for the hybrid architecture.

- `backup/backup-postgres.sh`: encrypted logical PostgreSQL backup uploader.
- `backup/RESTORE.md`: restore drill and operational controls.

These are implementation assets, not a claim that a backup schedule or second hosting environment is active. They require customer-controlled infrastructure, secrets, backup storage and an operator-approved schedule.

Do not put production credentials in this repository. Do not point a standby at production writes until replication, fencing and recovery tests have been completed.
