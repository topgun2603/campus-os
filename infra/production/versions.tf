terraform {
  required_version = ">= 1.10"

  # The same providers, at the same constraints, as infra/dev. The lock file
  # beside this one pins the same versions, so the two roots cannot disagree
  # about what an attribute means.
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

  /*
   * State in S3, in the production account, and the bucket is not named here.
   *
   * Production state holds the master database password in plain text, the
   * same as development's does (see database.tf for why that trade was kept).
   * So it lives in a bucket inside the production account, where a credential
   * for the development account cannot read it - which is most of the point
   * of having two accounts.
   *
   * The bucket name carries the account id, for the same global-uniqueness
   * reason as dev's, and the account id is deliberately not written into this
   * repository. A backend block cannot read a variable, so the bucket is
   * passed at init time instead - a "partial configuration":
   *
   *   terraform init -backend-config=backend.hcl
   *
   * backend.hcl.example shows the one line it needs. backend.hcl itself is
   * ignored by git. CI never initialises this backend: it validates with
   * -backend=false, which needs neither the bucket nor a credential.
   */
  backend "s3" {
    key          = "production/terraform.tfstate"
    region       = "ap-south-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  /*
   * The guard that makes "a separate account" mechanical rather than a
   * matter of remembering which profile is active.
   *
   * With allowed_account_ids set, the provider checks who it is before doing
   * anything at all, and refuses outright if the credentials belong to any
   * other account - the development one included. A plan run with the wrong
   * AWS_PROFILE fails on its first line instead of proposing to build a
   * production network inside the development account and bill it there.
   */
  allowed_account_ids = [var.aws_account_id]

  /*
   * Optional. Leave assume_role_arn unset to use whatever credentials the
   * shell already has - a named profile for the production account, as dev
   * uses one for its own.
   *
   * Set it when the production account sits in an AWS Organization and is
   * reached by assuming a role into it (OrganizationAccountAccessRole, or a
   * narrower one). allowed_account_ids above still applies to the assumed
   * identity, so a role ARN that points at the wrong account is refused too.
   */
  dynamic "assume_role" {
    for_each = var.assume_role_arn == null ? [] : [var.assume_role_arn]

    content {
      role_arn     = assume_role.value
      session_name = "ai-school-production-terraform"
    }
  }

  # The same four tags as dev, so Cost Explorer and the tag editor read the
  # same way in both accounts. Environment is what tells them apart.
  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
      Repository  = "github.com/SRI-REAL-TIME/ai-school-saas"
    }
  }
}
