variable "project" {
  description = "Prefixes every name, so the console is readable when a second project shares the account."
  type        = string
  default     = "ai-school"
}

variable "environment" {
  description = "dev. Production is a separate account, not a separate value here."
  type        = string
  default     = "dev"
}

variable "region" {
  description = "ap-south-1. The data is Indian students' and it stays in India."
  type        = string
  default     = "ap-south-1"
}

/*
 * Where the budget alarm goes.
 *
 * Required, with no default, on purpose. A default would either be somebody's
 * address baked into a repository or an address nobody reads - and a budget
 * alarm nobody reads is worse than none, because it is believed in.
 */
variable "alert_email" {
  description = "Address the budget alarm notifies. Required: an alarm nobody reads is worse than none."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email must be an email address. The budget is the first thing built and the only thing that warns you."
  }
}

variable "monthly_budget_usd" {
  description = "Warn at 80% of this and again when forecast to exceed it."
  type        = number
  default     = 10

  validation {
    condition     = var.monthly_budget_usd > 0
    error_message = "A budget of zero cannot be exceeded and therefore never warns."
  }
}

/*
 * How many API tasks run. Zero.
 *
 * This is the single variable that decides whether this account bills. The
 * cluster, the task definition and the service all exist at zero and cost
 * nothing; one task is roughly thirteen dollars a month - nine for Fargate and
 * $3.65 for the public IPv4 address it is given. It defaults to the safe side
 * rather than the useful one, because the useful one is a decision and the
 * safe one is not.
 */
variable "api_desired_count" {
  description = "Fargate tasks to run. 0 costs nothing; each one is about $13/month ($9 Fargate + $3.65 public IPv4)."
  type        = number
  default     = 0

  validation {
    condition     = var.api_desired_count >= 0 && var.api_desired_count <= 4
    error_message = "Between 0 and 4. More than that in a development account is a mistake, not a plan."
  }
}

/*
 * db.t3.micro, and not the Graviton one, which is worth explaining because it
 * looks like a worse choice.
 *
 * db.t4g.micro is cheaper and was the first pick. It is also not orderable for
 * PostgreSQL 16 in ap-south-1 - `aws rds describe-orderable-db-instance-options`
 * lists only t3.micro, t3.small and t4g.small. What makes that expensive to
 * discover is the error: AWS answers CreateDBInstance with
 * InsufficientDBInstanceCapacity, which reads as "try again later" and sent
 * two applies chasing availability zones and storage types before anybody
 * thought to ask what was on the menu.
 *
 * t3.micro is x86 rather than Graviton, is free-tier eligible on the same
 * terms - 750 hours a month for twelve months - and exists.
 */
variable "db_instance_class" {
  description = "db.t3.micro: free tier, and the smallest class ap-south-1 actually offers for Postgres 16."
  type        = string
  default     = "db.t3.micro"
}

variable "db_allocated_gb" {
  description = "20 GB is the free-tier allowance for general-purpose SSD."
  type        = number
  default     = 20
}

/*
 * Which repository may assume the GitHub Actions role.
 *
 * Not cosmetic. It is interpolated into the sub condition on the OIDC trust
 * policy, and that condition is the only thing standing between this role and
 * every GitHub Actions workflow in the world - they all present tokens from
 * the same issuer. Wrong value here means CI cannot assume the role; missing
 * condition means anybody can.
 */
variable "github_repository" {
  description = "owner/repo allowed to assume the ECR push role, matched exactly against the OIDC sub claim."
  type        = string
  default     = "SRI-REAL-TIME/ai-school-saas"

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Must be owner/repo. This is matched against an OIDC claim, so a typo means either no access or too much."
  }
}

variable "vpc_cidr" {
  description = "Private range for the VPC. /16 leaves room the account will never need but costs nothing."
  type        = string
  default     = "10.20.0.0/16"
}
