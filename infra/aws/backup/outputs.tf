output "backup_bucket_name" { value = aws_s3_bucket.backup.id }
output "backup_bucket_arn" { value = aws_s3_bucket.backup.arn }
output "github_backup_role_arn" { value = aws_iam_role.github_backup.arn }
output "aws_region" { value = var.aws_region }