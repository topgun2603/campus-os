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
    # Generates the Ed25519 keypair the API signs access tokens with. See
    # auth-keys.tf for why that is not a password in Secrets Manager.
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
  }

  /*
   * State in S3, not on a laptop.
   *
   * terraform.tfstate records everything that exists and holds the database
   * password in plain text. A laptop is one disk and one person, and a state
   * file in a repository is a credential in a repository.
   *
   * The bucket is created outside Terraform and cannot be otherwise: a backend
   * cannot create the bucket it is stored in. infra/README.md records the four
   * commands that made it, so nobody later finds a bucket they cannot account
   * for.
   *
   * use_lockfile is the S3 native lock, supported from Terraform 1.10. It
   * replaces the DynamoDB table this used to need, which is one fewer resource
   * and one fewer thing to pay for.
   *
   * The account id is in the bucket name because S3 bucket names are globally
   * unique across every AWS customer, and "ai-school-tfstate" would have been
   * taken by somebody unrelated years ago.
   */
  backend "s3" {
    bucket       = "ai-school-tfstate-415400464575"
    key          = "dev/terraform.tfstate"
    region       = "ap-south-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  /*
   * Every resource, tagged the same way, without any resource remembering to.
   *
   * The one that earns its place is ManagedBy: an untagged resource in an AWS
   * account is a resource nobody will dare delete, because nobody can tell
   * whether something depends on it.
   */
  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
      Repository  = "github.com/SRI-REAL-TIME/ai-school-saas"
    }
  }
}
