# AWS independent backup storage foundation

This Terraform module creates an S3 backup bucket with public access blocked, versioning, server-side encryption, Object Lock governance retention, and a narrowly scoped GitHub Actions OIDC upload role.

## Before applying

- Use a dedicated AWS account for backups where possible.
- Create or identify the GitHub Actions OIDC provider in IAM; pass its ARN as github_oidc_provider_arn.
- Review region, bucket name, retention and the GitHub branch trust restriction.
- Run terraform fmt, terraform validate and terraform plan; have an AWS administrator review the plan.
- Apply only after explicit approval and confirm the bucket policy, object lock and IAM permissions.

## Connect GitHub Actions

Set repository secret AWS_ROLE_ARN to the terraform output github_backup_role_arn and repository variable AWS_REGION to the selected region. The workflow also requires DATABASE_URL, AGE_RECIPIENT and BACKUP_S3_URI. BACKUP_S3_URI should be s3:// followed by the created bucket name and an optional prefix.

The workflow role is restricted to the configured repository branch and the production/ object prefix. It cannot read or delete backups.

## Important limitations

This provisions backup storage and an upload role only. It does not provision the standby backend, standby database, replication, DNS failover or a customer-owned server. The current Supabase Edge Function has not yet been extracted into a portable container service. Do not configure automatic write failover until there is one authoritative writer and database promotion fencing.

Object Lock governance mode is an additional deletion barrier, not a substitute for a separate AWS account, separate administrators and restore testing.