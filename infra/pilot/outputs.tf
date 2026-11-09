output "server_ip" {
  description = "The Elastic IP. Every GoDaddy A record points here."
  value       = aws_eip.app.public_ip
}

output "server_id" {
  description = "For Session Manager: aws ssm start-session --target <id>."
  value       = aws_instance.app.id
}

output "sites_nameservers" {
  description = "The four NS records to add at GoDaddy for campus-sites."
  value       = aws_route53_zone.sites.name_servers
}

output "database_host" {
  value = aws_db_instance.main.address
}

output "secrets" {
  description = "Secrets Manager names. The server reads them; only external is ever edited, by hand."
  value = {
    database = aws_secretsmanager_secret.db.name
    app      = aws_secretsmanager_secret.app.name
    external = aws_secretsmanager_secret.external.name
  }
}

output "uploads_bucket" {
  value = aws_s3_bucket.uploads.bucket
}

output "log_group" {
  value = aws_cloudwatch_log_group.app.name
}
