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
