/*
 * The pilot: every Campus OS service on one server, the database on RDS.
 *
 * Launches the last week of December 2026 and runs to June 2027 for five
 * schools on demo data (docs/deployment.md).
 * infra/production is the shape for real data from July - two servers behind a
 * load balancer, Multi-AZ - and is untouched by this stack. Both live in the
 * Campus OS account, never in 075473781955.
 */
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
  }

  # Partial configuration, as production: the bucket carries the account id,
  # which is not written into the repository. backend.hcl.example has the line.
  backend "s3" {
    key          = "pilot/terraform.tfstate"
    region       = "ap-south-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  # Refuses to run with credentials for any other account.
  allowed_account_ids = [var.aws_account_id]

  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
      Repository  = "github.com/topgun2603/campus-os"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name = "${var.project}-${var.environment}"
}
