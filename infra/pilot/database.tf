/*
 * PostgreSQL 16 on RDS, single-AZ for the pilot.
 *
 * Passwords are generated here and kept in one Secrets Manager secret. The
 * server reads it with its own role when it writes its env file, so no password
 * passes through a laptop or a terminal. The state file holds them too, which is
 * why the state bucket is in this account and nowhere else.
 */

resource "random_password" "master" {
  length  = 40
  special = false
}

resource "random_password" "app" {
  length  = 40
  special = false
}

resource "random_password" "ai" {
  length  = 40
  special = false
}

resource "random_password" "temporal" {
  length  = 40
  special = false
}

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id

  tags = { Name = local.name }
}

resource "aws_db_parameter_group" "main" {
  name   = "${local.name}-pg16"
  family = "postgres16"

  # TLS only. The images connect with sslmode=verify-full against the RDS bundle.
  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot"
  }

  # Anything slower than a second shows up in the log.
  parameter {
    name  = "log_min_duration_statement"
    value = "1000"
  }

  tags = { Name = "${local.name}-pg16" }
}

resource "aws_db_instance" "main" {
  identifier = local.name

  engine                     = "postgres"
  engine_version             = "16"
  auto_minor_version_upgrade = true
  instance_class             = var.db_instance_class

  allocated_storage     = var.db_allocated_gb
  max_allocated_storage = var.db_max_allocated_gb
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name  = "campus_os"
  username = "campus_os_root"
  password = random_password.master.result

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  parameter_group_name   = aws_db_parameter_group.main.name
  publicly_accessible    = false
  multi_az               = false

  backup_retention_period  = var.db_backup_retention_days
  backup_window            = "20:30-21:00" # 02:00-02:30 IST
  maintenance_window       = "sun:21:30-sun:22:30"
  copy_tags_to_snapshot    = true
  delete_automated_backups = false

  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name}-final"

  performance_insights_enabled          = true
  performance_insights_retention_period = 7
  enabled_cloudwatch_logs_exports       = ["postgresql"]

  tags = { Name = local.name }

  depends_on = [aws_cloudwatch_log_group.postgres]
}

resource "aws_cloudwatch_log_group" "postgres" {
  name              = "/aws/rds/instance/${local.name}/postgresql"
  retention_in_days = var.log_retention_days
}

resource "aws_secretsmanager_secret" "db" {
  name        = "${local.name}/database"
  description = "Campus OS pilot database: master, app, AI and Temporal credentials"

  # Seven days to undo a deletion.
  recovery_window_in_days = 7
}

locals {
  db_ssl = "sslmode=verify-full&sslrootcert=/app/rds-ca.pem"

  db_url = {
    for role, password in {
      campus_os_root = random_password.master.result
      campus_os_app  = random_password.app.result
      campus_os_ai   = random_password.ai.result
    } :
    role => format(
      "postgresql://%s:%s@%s:%d/%s?%s",
      role, password, aws_db_instance.main.address, aws_db_instance.main.port, "campus_os", local.db_ssl,
    )
  }
}

resource "aws_secretsmanager_secret_version" "db" {
  secret_id = aws_secretsmanager_secret.db.id

  secret_string = jsonencode({
    host = aws_db_instance.main.address
    port = aws_db_instance.main.port

    # The master owns every table and bypasses row level security: migrations
    # and setup only, never the API.
    migration_url     = local.db_url["campus_os_root"]
    master_password   = random_password.master.result
    app_password      = random_password.app.result
    app_url           = local.db_url["campus_os_app"]
    ai_password       = random_password.ai.result
    ai_url            = local.db_url["campus_os_ai"]
    temporal_password = random_password.temporal.result
  })
}
