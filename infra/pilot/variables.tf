variable "project" {
  description = "Prefixes every name."
  type        = string
  default     = "campus-os"
}

variable "environment" {
  description = "Part of every name and the Environment tag."
  type        = string
  default     = "pilot"
}

variable "region" {
  description = "ap-south-1 (Mumbai). Students' records stay in India."
  type        = string
  default     = "ap-south-1"

  validation {
    condition     = var.region == "ap-south-1"
    error_message = "The pilot is ap-south-1. Moving region is a design decision, not a variable."
  }
}

variable "aws_account_id" {
  description = "The Campus OS account id (12 digits). Terraform refuses to run against any other account."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id must be a 12-digit account id."
  }

  # The management account holds other products' workloads.
  validation {
    condition     = var.aws_account_id != "075473781955"
    error_message = "That is the management account. Campus OS runs in its own account."
  }
}

variable "domain" {
  description = "The company domain. Its DNS is at GoDaddy; only campus-sites is delegated to Route 53."
  type        = string
  default     = "lurasoftwaresolutions.com"
}

variable "alert_email" {
  description = "Receives alarm emails. AWS sends a confirmation link that must be clicked once."
  type        = string
}

variable "ssh_cidrs" {
  description = "Addresses allowed to SSH to the server, as /32s. The operator's current IP."
  type        = list(string)

  validation {
    condition     = length(var.ssh_cidrs) > 0 && alltrue([for c in var.ssh_cidrs : can(cidrnetmask(c)) && c != "0.0.0.0/0"])
    error_message = "ssh_cidrs must be specific addresses, never 0.0.0.0/0."
  }
}

variable "ssh_public_key" {
  description = "The operator's SSH public key (ed25519). The private half never leaves the operator's machine."
  type        = string
}

variable "instance_type" {
  description = "The app server. t4g.xlarge: 4 vCPU, 16 GB, ARM."
  type        = string
  default     = "t4g.xlarge"
}

variable "root_volume_gb" {
  description = "The server's disk. Images and their build cache live here."
  type        = number
  default     = 60
}

variable "db_instance_class" {
  description = "RDS class. db.t4g.small: 2 vCPU, 2 GB."
  type        = string
  default     = "db.t4g.small"
}

variable "db_allocated_gb" {
  description = "Initial database storage. RDS grows it up to db_max_allocated_gb on its own."
  type        = number
  default     = 20
}

variable "db_max_allocated_gb" {
  description = "Ceiling for storage autoscaling."
  type        = number
  default     = 100
}

variable "db_backup_retention_days" {
  description = "Point-in-time restore window. 7 for the pilot; 14 or more once real data arrives."
  type        = number
  default     = 7
}

variable "log_retention_days" {
  description = "How long container logs are kept in CloudWatch."
  type        = number
  default     = 30
}
