/*
 * Names and addresses only. No output here carries a credential: the
 * database and JWT secrets are reported by name, to be read in Secrets
 * Manager, as in dev.
 */

output "vpc_id" {
  description = "The production VPC."
  value       = aws_vpc.main.id
}

output "alb_dns_name" {
  description = "Point api_domain at this (CNAME), unless route53_zone_id is set, in which case it already is."
  value       = aws_lb.api.dns_name
}

output "api_url" {
  description = "Where the API answers, once DNS points at the load balancer."
  value       = "https://${var.api_domain}"
}

/*
 * The record ACM needs to see before it will issue the certificate. Needed
 * by hand only when the domain's DNS is not in Route 53; see the README's
 * two-step apply. It stays in DNS for good - ACM checks it again at every
 * renewal.
 */
output "acm_validation_record" {
  description = "The CNAME to add at the DNS provider so ACM can issue and renew the certificate."
  value = {
    name  = local.acm_validation.resource_record_name
    type  = local.acm_validation.resource_record_type
    value = local.acm_validation.resource_record_value
  }
}

output "database_endpoint" {
  description = "Host and port. Reachable only from the API security group, inside the database subnets."
  value       = "${aws_db_instance.main.address}:${aws_db_instance.main.port}"
}

output "database_secret" {
  description = "Secrets Manager name holding the connection strings. Read it there, not here."
  value       = aws_secretsmanager_secret.db.name
}

output "uploads_bucket" {
  description = "Where a school's files go, once the API writes to S3 rather than local disk."
  value       = aws_s3_bucket.uploads.bucket
}

output "ecr_repository" {
  description = "Set as the PRODUCTION_ECR_REPOSITORY repository variable."
  value       = aws_ecr_repository.api.repository_url
}

output "github_actions_role_arn" {
  description = "Set as the PRODUCTION_AWS_ROLE_ARN repository variable. Assumable only by an approved job in the production environment."
  value       = aws_iam_role.github_actions.arn
}

output "migrate_command" {
  description = "Run the migrations from inside the VPC, at the same commit as the API."
  value = format(
    "aws ecs run-task --cluster %s --task-definition %s --launch-type FARGATE --network-configuration 'awsvpcConfiguration={subnets=[%s],securityGroups=[%s],assignPublicIp=DISABLED}'",
    aws_ecs_cluster.main.name,
    aws_ecs_task_definition.migrate.family,
    join(",", [for s in aws_subnet.private : s.id]),
    aws_security_group.api.id,
  )
}

/*
 * The estimate in the README, as arithmetic on what this apply actually
 * configured, so a changed variable changes the number rather than leaving a
 * stale one in a document. ap-south-1 list prices; usage-based charges (NAT
 * data, LCUs, log ingestion) are a rough allowance, not a measurement.
 */
locals {
  # Multi-AZ monthly price for the classes worth considering. Anything else
  # is reported as unestimated rather than guessed at.
  rds_multi_az_monthly = {
    "db.t3.micro"  = 26
    "db.t3.small"  = 53
    "db.t4g.small" = 47
  }

  cost = {
    nat = 41 * length(local.nat_azs)

    # $3.65 a month for every public IPv4 address, which AWS has charged
    # since 2024: one per NAT Gateway and one per zone for the load balancer.
    ipv4 = ceil(3.65 * (length(local.nat_azs) + var.az_count))

    alb     = 20 # $17.50 for the hours, plus an allowance for LCUs
    rds     = lookup(local.rds_multi_az_monthly, var.db_instance_class, 0)
    storage = ceil(var.db_allocated_gb * 0.26) # gp3, Multi-AZ
    fargate = ceil(9 * var.api_desired_count * var.api_cpu / 256)
    redis   = 12 * var.redis_node_count # cache.t4g.micro; other classes are not estimated
    other   = 3                         # two secrets, logs, ECR, NAT data at low traffic
  }
}

output "monthly_cost_note" {
  description = "What this shape costs, approximately, so nobody has to work it out."
  value = format(
    "About $%d/month: NAT $%d (%d gateway(s)), public IPv4 $%d, load balancer ~$%d, RDS %s Multi-AZ %s + storage ~$%d, Fargate ~$%d (%d task(s)), Redis ~$%d (%d node(s)), other ~$%d.",
    sum(values(local.cost)),
    local.cost.nat,
    length(local.nat_azs),
    local.cost.ipv4,
    local.cost.alb,
    var.db_instance_class,
    local.cost.rds == 0 ? "(not estimated)" : format("$%d", local.cost.rds),
    local.cost.storage,
    local.cost.fargate,
    var.api_desired_count,
    local.cost.redis,
    var.redis_node_count,
    local.cost.other,
  )
}

# ------------------------------------------------------------------ the LMS

output "learn_urls" {
  description = "The marketplace site and learn-api, once learn_domain is set (S4-OPS-20)."
  value = local.learn ? {
    marketplace = "https://${var.learn_domain}"
    learn_api   = "https://${local.learn_api_host}"
  } : null
}

output "learn_ecr_repositories" {
  description = "Where the learn-production-image workflow pushes: set PRODUCTION_LEARN_API_ECR_REPOSITORY and PRODUCTION_MARKETPLACE_ECR_REPOSITORY to these."
  value = local.learn ? {
    learn_api   = aws_ecr_repository.learn_api[0].repository_url
    marketplace = aws_ecr_repository.marketplace[0].repository_url
  } : null
}

output "learn_acm_validation_records" {
  description = "The two CNAMEs that prove the LMS names, to add by hand when learn_route53_zone_id is null."
  value = [for v in local.learn_validations : {
    name  = v.resource_record_name
    type  = v.resource_record_type
    value = v.resource_record_value
  }]
}
