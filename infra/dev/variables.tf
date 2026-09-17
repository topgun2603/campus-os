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
 * nothing; one task is roughly nine dollars a month. It defaults to the safe
 * side rather than the useful one, because the useful one is a decision and
 * the safe one is not.
 */
variable "api_desired_count" {
  description = "Fargate tasks to run. 0 costs nothing; each one is about $9/month."
  type        = number
  default     = 0

  validation {
    condition     = var.api_desired_count >= 0 && var.api_desired_count <= 4
    error_message = "Between 0 and 4. More than that in a development account is a mistake, not a plan."
  }
}

variable "db_instance_class" {
  description = "db.t4g.micro is inside the twelve-month free tier: 750 hours a month."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_gb" {
  description = "20 GB is the free-tier allowance for general-purpose SSD."
  type        = number
  default     = 20
}

variable "vpc_cidr" {
  description = "Private range for the VPC. /16 leaves room the account will never need but costs nothing."
  type        = string
  default     = "10.20.0.0/16"
}
