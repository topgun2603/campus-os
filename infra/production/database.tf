/*
 * Postgres 16, Multi-AZ, in the database subnets.
 *
 * Everything infra/dev/database.tf says it would invert for production is
 * inverted here: deletion protection on, a final snapshot on destroy, changes
 * held for the maintenance window. Plus the one dev could not afford: a
 * synchronous standby in a second zone, which RDS fails over to on its own
 * in about a minute when the primary or its zone is lost.
 *
 * The secret's shape - url for migrations, app_url for the API, both with
 * verify-full TLS - is dev's, deliberately identical. The migrate CLI and the
 * API read the same keys in both accounts, and S1-INF-08 and S1-INF-09 found
 * every way that shape can be wrong, so it is copied rather than redesigned.
 */

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = [for s in aws_subnet.database : s.id]

  tags = { Name = local.name }
}

/*
 * Generated, as in dev, and with the same caveat stated plainly: these two
 * passwords are in the Terraform state.
 *
 * That was weighed against the alternatives and kept. RDS-managed master
 * passwords rotate on a schedule Terraform cannot see, which breaks the
 * assembled `url` the migrate task reads; write-only arguments with ephemeral
 * passwords keep them out of state but turn a half-finished first apply into
 * a database and a secret that disagree. What makes the state acceptable is
 * where it lives: a versioned, encrypted bucket inside the production
 * account, which no development credential can read. Anybody who can read
 * that bucket can already read Secrets Manager here.
 */
resource "random_password" "db" {
  length           = 32
  special          = true
  override_special = "!#$%&*()-_=+[]{}<>:?"
}

resource "random_password" "app" {
  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "db" {
  name        = "${local.name}/database"
  description = "Postgres master and application credentials and connection strings for ${local.name}."

  /*
   * Thirty days, AWS's default, where dev uses the minimum seven.
   *
   * Dev shortens it so that destroy-then-apply works within a week. Nobody
   * should be destroying this, and if somebody does, a month to notice and
   * restore the secret is the safety net worth having.
   */
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "db" {
  secret_id = aws_secretsmanager_secret.db.id

  secret_string = jsonencode({
    username = aws_db_instance.main.username
    password = random_password.db.result
    host     = aws_db_instance.main.address
    port     = aws_db_instance.main.port
    database = aws_db_instance.main.db_name

    # The master, for migrations only. It owns every table and bypasses row
    # level security; the API must never be given it.
    url = format(
      "postgresql://%s:%s@%s:%d/%s?%s",
      aws_db_instance.main.username,
      urlencode(random_password.db.result),
      aws_db_instance.main.address,
      aws_db_instance.main.port,
      aws_db_instance.main.db_name,
      local.db_ssl,
    )

    # ai_school_app: owns nothing, subject to every policy. This is the
    # API's. The migrate task's bootstrap sets the role's password from
    # app_password, so the two cannot disagree.
    app_username = "ai_school_app"
    app_password = random_password.app.result
    app_url = format(
      "postgresql://%s:%s@%s:%d/%s?%s",
      "ai_school_app",
      urlencode(random_password.app.result),
      aws_db_instance.main.address,
      aws_db_instance.main.port,
      aws_db_instance.main.db_name,
      local.db_ssl,
    )
  })
}

# Dev's, verbatim, for the reasons written there: verify-full rather than
# require, and the RDS bundle the Dockerfile fetches as the root.
locals {
  db_ssl = "sslmode=verify-full&sslrootcert=/app/rds-ca.pem"
}

/*
 * Postgres logs, kept for log_retention_days. Created here rather than left
 * to RDS, which would create the group itself with retention set to "never
 * expire".
 */
resource "aws_cloudwatch_log_group" "db" {
  name              = "/aws/rds/instance/${local.name}/postgresql"
  retention_in_days = var.log_retention_days

  tags = { Name = "${local.name}-db" }
}

resource "aws_db_instance" "main" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  db_name  = "ai_school"
  username = "ai_school_root"
  password = random_password.db.result

  /*
   * gp3, which dev avoided only because the free tier is written for gp2.
   * There is no free tier here, and gp3 is the cheaper of the two per GB with
   * a 3,000 IOPS baseline that gp2 only reaches at a terabyte.
   *
   * max_allocated_storage turns on storage autoscaling: when free space runs
   * low, RDS grows the volume instead of letting a full disk stop every
   * school's writes at once.
   */
  allocated_storage     = var.db_allocated_gb
  max_allocated_storage = var.db_max_allocated_gb
  storage_type          = "gp3"

  /*
   * Encrypted with the account's AWS-managed RDS key. A customer-managed KMS
   * key would add $1 a month and the ability to share snapshots across
   * accounts; neither is needed yet, and the switch requires a snapshot and
   * restore, so it is a decision to make before a school's data lands rather
   * than after, if at all.
   */
  storage_encrypted = true

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false

  # The point of this file. A standby in another zone, kept in sync, failed
  # over to automatically.
  multi_az = true

  backup_retention_period = var.db_backup_retention_days
  backup_window           = "18:30-19:00" # midnight IST, when no school is using it
  maintenance_window      = "sun:19:30-sun:20:30"
  copy_tags_to_snapshot   = true

  auto_minor_version_upgrade = true

  enabled_cloudwatch_logs_exports = ["postgresql"]

  /*
   * The three safety nets dev turns off, turned on.
   *
   * deletion_protection makes AWS refuse to delete the instance, whatever
   * Terraform or the console asks. A final snapshot means even a deliberate
   * deletion leaves the data behind. apply_immediately = false holds changes
   * that need a restart for the Sunday window rather than taking the
   * database down in the middle of a school day.
   */
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name}-final"
  apply_immediately         = false

  # Terraform's own guard, in front of AWS's. `terraform destroy` fails at
  # plan time rather than relying on deletion protection to stop it.
  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = local.name }

  depends_on = [aws_cloudwatch_log_group.db]
}
