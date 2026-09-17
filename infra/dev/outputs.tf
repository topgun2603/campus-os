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

output "migrate_command" {
  description = "Run the migrations from inside the VPC. The database admits nothing else."
  value = join(" ", [
    "aws ecs run-task --cluster ${aws_ecs_cluster.main.name}",
    "--task-definition ${aws_ecs_task_definition.migrate.family}",
    "--launch-type FARGATE --network-configuration",
    "'awsvpcConfiguration={subnets=[${join(",", [for s in aws_subnet.public : s.id])}],",
    "securityGroups=[${aws_security_group.api.id}],assignPublicIp=ENABLED}'",
  ])
}

output "running_tasks" {
  description = "API tasks running. 0 costs nothing; raise api_desired_count when you want it up."
  value       = var.api_desired_count
}

output "monthly_cost_note" {
  description = "What this shape costs, so nobody has to go and work it out."
  value = var.api_desired_count == 0 ? join(" ", [
    "About $1/month: one Secrets Manager secret at $0.40, everything else",
    "inside the free tier for twelve months. No task is running.",
    ]) : format(
    "About $%d/month: $0.40 for the secret plus roughly $9 per running Fargate task (%d running).",
    1 + (9 * var.api_desired_count),
    var.api_desired_count,
  )
}
