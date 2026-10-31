variable "project" {
  description = "Prefixes every name. The same value as dev, so the two accounts read alike."
  type        = string
  default     = "ai-school"
}

variable "environment" {
  description = "production. Part of every name and the Environment tag."
  type        = string
  default     = "production"
}

/*
 * ap-south-1, and validated rather than merely defaulted.
 *
 * In dev the region is a default somebody could override for an experiment.
 * Here it is the data-residency constraint: this account holds Indian
 * students' records, and a typo in a tfvars file must not be able to build
 * the database in another country.
 */
variable "region" {
  description = "ap-south-1 (Mumbai). The data is Indian students' and it stays in India."
  type        = string
  default     = "ap-south-1"

  validation {
    condition     = var.region == "ap-south-1"
    error_message = "Production is ap-south-1. Students' records stay in India; moving region is a design decision, not a variable."
  }
}

/*
 * The production account's id. Required, never defaulted, never written into
 * this repository.
 *
 * It feeds allowed_account_ids in versions.tf, which is what makes the
 * provider refuse to run against any other account.
 *
 * The one id that is named below is the development account's, and only to
 * refuse it. It is already public in infra/dev/versions.tf; repeating it here
 * turns "production is a separate account" from an intention into a check.
 */
variable "aws_account_id" {
  description = "The production AWS account id (12 digits). Terraform refuses to run against any other account."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id must be the 12-digit id of the production account."
  }

  validation {
    condition     = var.aws_account_id != "415400464575"
    error_message = "That is the development account. Production is a separate account so that a mistake in one cannot bill or break the other."
  }
}

variable "assume_role_arn" {
  description = "Optional role to assume into the production account. Leave null to use the shell's credentials (a named profile)."
  type        = string
  default     = null

  validation {
    condition     = var.assume_role_arn == null || can(regex("^arn:aws:iam::[0-9]{12}:role/.+$", var.assume_role_arn))
    error_message = "assume_role_arn must be an IAM role ARN, or null."
  }
}

/*
 * Required, with no default, for the same reason as dev's: a default would be
 * somebody's address in a repository or an address nobody reads.
 */
variable "alert_email" {
  description = "Address the budget alarm notifies."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email must be an email address."
  }
}

/*
 * Set just above what the shape is expected to cost, not at a round number
 * well above it. The point of the forecast alarm is to say "this month is not
 * the month you planned" while there is time to look, and a budget with
 * fifty dollars of headroom never says it.
 */
variable "monthly_budget_usd" {
  description = "Warn at 80% of this and when the month is forecast to exceed it. The expected bill is about $149."
  type        = number
  default     = 175

  validation {
    condition     = var.monthly_budget_usd > 0
    error_message = "A budget of zero cannot be exceeded and therefore never warns."
  }
}

# ------------------------------------------------------------------ network

/*
 * Not the development range. Nothing peers the two VPCs today, but the day a
 * VPN or a peering connection is wanted, overlapping ranges make it
 * impossible, and choosing differently now costs nothing.
 */
variable "vpc_cidr" {
  description = "Private range for the production VPC. Deliberately not dev's 10.20.0.0/16."
  type        = string
  default     = "10.30.0.0/16"
}

/*
 * Two availability zones: what the load balancer and Multi-AZ RDS both
 * require, and what the item asks for.
 *
 * Three is allowed and costs nothing in subnets. Dev's first apply failed
 * with InsufficientDBInstanceCapacity partly because only two zones were on
 * offer (see infra/dev/network.tf), and if that happens here, raising this to
 * 3 gives RDS somewhere else to look. It adds a NAT Gateway only when
 * nat_gateway_per_az is also true.
 */
variable "az_count" {
  description = "Availability zones to spread across. 2 is the minimum for the ALB and Multi-AZ RDS."
  type        = number
  default     = 2

  validation {
    condition     = var.az_count >= 2 && var.az_count <= 3
    error_message = "2 or 3. ap-south-1 has three zones, and fewer than two defeats the purpose of this shape."
  }
}

/*
 * One NAT Gateway or one per zone. The single biggest line on this bill.
 *
 * false (the default): one gateway, about $41 a month. If its zone fails,
 * tasks in the other zone keep serving requests - inbound traffic comes
 * through the load balancer, which never touches NAT - but they cannot pull
 * an image, read a secret at launch or ship a log line until the zone comes
 * back. Running tasks survive; replacing them does not. Cross-zone traffic to
 * the gateway is also charged at $0.01/GB each way.
 *
 * true: one per zone, about $82 a month for two. Each zone keeps its own way
 * out, and a zone outage costs only the capacity in that zone.
 *
 * One is right while a zone outage would be an inconvenience rather than a
 * breach of a promise to a school. The day there is an uptime commitment in
 * a contract, this is the variable to flip.
 */
variable "nat_gateway_per_az" {
  description = "true: a NAT Gateway in every zone (~$41/month each). false: one shared gateway, a single zone of failure for outbound traffic."
  type        = bool
  default     = false
}

# ------------------------------------------------------------- load balancer

/*
 * The hostname the API answers on, and the name on its certificate.
 */
variable "api_domain" {
  description = "Hostname the API is served on, e.g. api.example.in. The ACM certificate is issued for this name."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.api_domain))
    error_message = "api_domain must be a lower-case hostname such as api.example.in."
  }
}

/*
 * Optional. With a Route 53 hosted zone for the domain, Terraform writes the
 * certificate's validation record and the API's alias record itself and the
 * apply finishes in one go.
 *
 * Without one - the domain's DNS lives at a registrar or with Cloudflare -
 * the two records are added by hand. infra/production/README.md has the
 * two-step apply that makes that work.
 */
variable "route53_zone_id" {
  description = "Hosted zone for api_domain, if its DNS is in Route 53 in this account. null means records are added by hand."
  type        = string
  default     = null
}

# --------------------------------------------------------------- the API

/*
 * Two tasks, one per zone, so that losing a zone or a task is a capacity
 * event rather than an outage.
 *
 * 0 is allowed, and is how the first apply should be run: the ECR
 * repository is created empty, and a service asked to run two tasks of an
 * image that does not exist yet just fails to pull them in a loop. Apply at
 * 0, push the image, apply again at 2.
 */
variable "api_desired_count" {
  description = "Fargate tasks behind the load balancer. 2 spreads across both zones; 0 only for the first apply."
  type        = number
  default     = 2

  validation {
    condition     = var.api_desired_count >= 0 && var.api_desired_count <= 8
    error_message = "Between 0 and 8. More than that is a scaling policy's job, not a variable's."
  }
}

/*
 * Which build runs. A commit sha, never `latest`.
 *
 * Dev's task definition points at :latest so that a push is enough to change
 * what would run there. Production does the opposite: the repository's tags
 * are immutable and the task definition names one commit, so "what is
 * running?" has a one-word answer and rolling back is applying the previous
 * sha. Deploying is `terraform apply -var api_image_tag=<sha>`, which is a
 * person deciding, out loud, with a plan in front of them.
 */
variable "api_image_tag" {
  description = "The 40-character git sha of the image to run. Pushed by the production-image workflow."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{40}$", var.api_image_tag))
    error_message = "api_image_tag must be a full 40-character commit sha. Production does not run `latest`."
  }
}

# The smallest Fargate size, the same as dev: about $9.50/month per task.
variable "api_cpu" {
  description = "Fargate CPU units per task. 256 = 0.25 vCPU."
  type        = number
  default     = 256
}

variable "api_memory" {
  description = "Fargate memory (MiB) per task. Must be a valid pairing with api_cpu."
  type        = number
  default     = 512
}

variable "log_retention_days" {
  description = "CloudWatch retention for the API and migration logs. Dev keeps 7."
  type        = number
  default     = 90

  validation {
    condition     = contains([30, 60, 90, 120, 150, 180, 365, 400, 545, 731], var.log_retention_days)
    error_message = "One of CloudWatch's retention values, and at least 30: an incident is often noticed weeks after it happens."
  }
}

# --------------------------------------------------------------- database

/*
 * db.t3.micro, Multi-AZ: about $26 a month for the pair.
 *
 * Small for production and chosen on purpose: the first school's traffic
 * fits on it, and changing class is a modify-in-place that Multi-AZ performs
 * by upgrading the standby first and failing over, which is about a minute of
 * interruption. db.t3.small (about $53 Multi-AZ) or db.t4g.small is the first
 * step up; both are orderable for Postgres 16 in ap-south-1. db.t4g.micro is
 * not - see infra/dev/variables.tf for how that was found.
 */
variable "db_instance_class" {
  description = "RDS instance class. Multi-AZ doubles its hourly price."
  type        = string
  default     = "db.t3.micro"
}

variable "db_allocated_gb" {
  description = "Initial storage. Autoscales up to db_max_allocated_gb."
  type        = number
  default     = 20
}

variable "db_max_allocated_gb" {
  description = "Storage autoscaling ceiling. RDS grows the volume rather than letting a full disk stop the database."
  type        = number
  default     = 100
}

/*
 * Fourteen days of point-in-time recovery, twice dev's seven.
 *
 * Automated backups are free up to the size of the database, and the cost
 * that matters is the other one: a mistake noticed on day ten is
 * recoverable, and with seven days it is not.
 */
variable "db_backup_retention_days" {
  description = "Automated backup and point-in-time-recovery window, in days (1-35)."
  type        = number
  default     = 14

  validation {
    condition     = var.db_backup_retention_days >= 7 && var.db_backup_retention_days <= 35
    error_message = "Between 7 and 35. Production with less than a week of recovery is not production."
  }
}

# --------------------------------------------------------------------- CI

/*
 * Matched against the OIDC sub claim, together with the environment name
 * below. See github-oidc.tf.
 */
variable "github_repository" {
  description = "owner/repo allowed to push images into this account's ECR."
  type        = string
  default     = "SRI-REAL-TIME/ai-school-saas"

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Must be owner/repo. This is matched against an OIDC claim, so a typo means either no access or too much."
  }
}

variable "github_environment" {
  description = "GitHub Actions environment whose jobs may assume the production role. Its required reviewers are the manual gate."
  type        = string
  default     = "production"
}

variable "redis_node_type" {
  description = "ElastiCache node class for the chat Redis. About $12 a month a node in ap-south-1."
  type        = string
  default     = "cache.t4g.micro"
}

variable "redis_node_count" {
  description = "Nodes in the chat Redis: 2 is a primary and a replica in another zone (failover); 1 saves about $12 and accepts a dropped subscription when the node is replaced."
  type        = number
  default     = 2

  validation {
    condition     = var.redis_node_count >= 1 && var.redis_node_count <= 3
    error_message = "One to three nodes. Chat events are pub/sub; more is not more capacity."
  }
}

# ------------------------------------------------------------------ the LMS

/*
 * The LMS on its own (S4-OPS-20, ADR-0025): learn-api and the marketplace
 * site, deployed apart from the school API so that neither's release can take
 * the other down. Nothing in learn.tf exists until this is set: the school
 * product runs alone without it, and setting it is the decision to launch the
 * LMS in this account.
 *
 * The site answers on the domain itself and learn-api on api.<domain>; both
 * names are on one certificate, served by the same load balancer as the
 * school API, so the LMS costs no second load balancer.
 */
variable "learn_domain" {
  description = "The LMS site's domain, e.g. learn.example.in; learn-api is api.<it>. null leaves the LMS out of this account."
  type        = string
  default     = null

  validation {
    condition     = var.learn_domain == null || can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.learn_domain))
    error_message = "learn_domain must be a lower-case hostname such as learn.example.in, or null."
  }
}

variable "learn_route53_zone_id" {
  description = "Hosted zone for learn_domain, if its DNS is in Route 53 in this account. null means records are added by hand."
  type        = string
  default     = null
}

/*
 * Commit shas, as for the API, pushed by the learn-production-image workflow.
 * Required once learn_domain is set; ignored while it is not.
 */
variable "learn_api_image_tag" {
  description = "The 40-character git sha of the learn-api image to run."
  type        = string
  default     = null

  validation {
    condition     = var.learn_domain == null || can(regex("^[0-9a-f]{40}$", coalesce(var.learn_api_image_tag, "-")))
    error_message = "With learn_domain set, learn_api_image_tag must be a full 40-character commit sha."
  }
}

variable "marketplace_image_tag" {
  description = "The 40-character git sha of the marketplace site image to run."
  type        = string
  default     = null

  validation {
    condition     = var.learn_domain == null || can(regex("^[0-9a-f]{40}$", coalesce(var.marketplace_image_tag, "-")))
    error_message = "With learn_domain set, marketplace_image_tag must be a full 40-character commit sha."
  }
}

# Two of each, one per zone, as for the API; 0 for the first apply, before the
# images are pushed.
variable "learn_api_desired_count" {
  description = "learn-api tasks behind the load balancer."
  type        = number
  default     = 2

  validation {
    condition     = var.learn_api_desired_count >= 0 && var.learn_api_desired_count <= 8
    error_message = "Between 0 and 8."
  }
}

variable "marketplace_desired_count" {
  description = "Marketplace site tasks behind the load balancer."
  type        = number
  default     = 2

  validation {
    condition     = var.marketplace_desired_count >= 0 && var.marketplace_desired_count <= 8
    error_message = "Between 0 and 8."
  }
}

variable "learn_task_cpu" {
  description = "Fargate CPU units per learn-api and marketplace task. 256 = 0.25 vCPU."
  type        = number
  default     = 256
}

variable "learn_task_memory" {
  description = "Fargate memory (MiB) per learn-api and marketplace task."
  type        = number
  default     = 512
}

variable "marketplace_name" {
  description = "The marketplace's display name until the owner chooses one."
  type        = string
  default     = "Learn"
}
