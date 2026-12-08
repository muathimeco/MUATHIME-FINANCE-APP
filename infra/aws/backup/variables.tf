variable "aws_region" {
  type        = string
  description = "AWS region for the independent backup bucket."
}

variable "backup_bucket_name" {
  type        = string
  description = "Globally unique S3 bucket name; use a separate AWS account where possible."
}

variable "github_oidc_provider_arn" {
  type        = string
  description = "ARN of the existing GitHub Actions OIDC provider in this AWS account."
}

variable "github_repository" {
  type    = string
  default = "muathimeco/MUATHIME-FINANCE-APP"
}
variable "github_branch" {
  type    = string
  default = "architecture/hybrid-provider-portability"
}
variable "name_prefix" {
  type    = string
  default = "muathime"
}
variable "environment" {
  type    = string
  default = "production"
}

variable "retention_days" {
  type    = number
  default = 35
  validation {
    condition     = var.retention_days >= 1 && var.retention_days <= 3650
    error_message = "Retention must be between 1 and 3650 days."
  }
}

variable "noncurrent_version_days" {
  type    = number
  default = 365
}