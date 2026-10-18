output "vpc_id" {
  description = "The VPC everything sits in."
  value       = aws_vpc.main.id
}

output "database_endpoint" {
  description = "Host and port. Reachable only from the API's security group."
  value       = "${aws_db_instance.main.address}:${aws_db_instance.main.port}"
}

/*
 * The secret's name, not the secret.
 *
 * Marking it sensitive would still put it in the state file and one
 * `terraform output -json` away from a terminal history. What somebody
 * actually needs is where to go and read it, which is this.
 */
output "database_secret" {
  description = "Secrets Manager name holding the connection string. Read it there, not here."
  value       = aws_secretsmanager_secret.db.name
}

output "uploads_bucket" {
  description = "Where a school's files go."
  value       = aws_s3_bucket.uploads.bucket
}

output "ecr_repository" {
  description = "Push the API image here. The task definition reads :latest."
  value       = aws_ecr_repository.api.repository_url
}

/*
 * The two values CI needs, and they are repository variables rather than
 * secrets on purpose.
 *
 * Neither is confidential. A role ARN is useless without a trust policy that
 * accepts you, and that policy names this one repository's default branch.
 * Storing them as secrets would only hide them from the workflow log, where
 * seeing which role a run assumed is the first thing you want during a
 * permissions problem.
 *
 *   gh variable set AWS_ROLE_ARN    --body "$(terraform output -raw github_actions_role_arn)"
 *   gh variable set ECR_REPOSITORY  --body "$(terraform output -raw ecr_repository)"
 */
output "github_actions_role_arn" {
  description = "Set as the AWS_ROLE_ARN repository variable. Until it is, CI builds the image and discards it."
  value       = aws_iam_role.github_actions.arn
}

/*
 * The network configuration, built once and used by both commands below.
 *
 * Assembled as a single string rather than with join(" ", [...]) across the
 * shorthand, which is how the first version of this shipped a space after
 * "subnets=[...]," - and the AWS CLI rejects the whole argument rather than
 * ignoring the space.
 */
locals {
  run_task_network = format(
    "awsvpcConfiguration={subnets=[%s],securityGroups=[%s],assignPublicIp=ENABLED}",
    join(",", [for s in aws_subnet.public : s.id]),
    aws_security_group.api.id,
  )
}

output "migrate_command" {
  description = "Run the migrations from inside the VPC. The database admits nothing else."
  value = format(
    "aws ecs run-task --cluster %s --task-definition %s --launch-type FARGATE --network-configuration '%s'",
    aws_ecs_cluster.main.name,
    aws_ecs_task_definition.migrate.family,
    local.run_task_network,
  )
}

/*
 * One API task, by hand, without touching api_desired_count.
 *
 * run-task starts a task that nothing restarts when it stops, which is what
 * you want for looking at something. Raising desired_count on the service
 * instead means the scheduler keeps it alive until you remember to put it
 * back, and forgetting is how a development account quietly bills $13 a month
 * forever.
 */
output "run_api_once_command" {
  description = "Start a single API task to watch it run. Stop it with: aws ecs stop-task --cluster ... --task <arn>"
  value = format(
    "aws ecs run-task --cluster %s --task-definition %s --launch-type FARGATE --network-configuration '%s'",
    aws_ecs_cluster.main.name,
    aws_ecs_task_definition.api.family,
    local.run_task_network,
  )
}

output "running_tasks" {
  description = "API tasks running. 0 costs nothing; raise api_desired_count when you want it up."
  value       = var.api_desired_count
}

/*
 * Two secrets, not one: the database's connection string and the JWT keys,
 * $0.40 each. And a running task costs more than its Fargate hours, because
 * assign_public_ip gives every one an address of its own and AWS has billed
 * $3.65 a month for each public IPv4 address since 2024 - the same charge
 * production's note counts for its NAT and load balancer.
 */
output "monthly_cost_note" {
  description = "What this shape costs, so nobody has to go and work it out."
  value = var.api_desired_count == 0 ? join(" ", [
    "About $1/month: two Secrets Manager secrets at $0.40 each, everything else",
    "inside the free tier for twelve months. No task is running, so no public address is billed.",
    ]) : format(
    "About $%d/month: $0.80 for the two secrets plus roughly $13 per running Fargate task - $9 for the task and $3.65 for its public IPv4 address (%d running).",
    ceil(0.80 + (9 + 3.65) * var.api_desired_count),
    var.api_desired_count,
  )
}
