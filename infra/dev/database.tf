/*
 * Postgres 16, which is what db/migrations is written against.
 *
 * db.t4g.micro on the twelve-month free tier: 750 hours a month, which covers
 * one instance running continuously. After twelve months it becomes about $13
 * a month, and AWS will not remind anybody.
 */

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = [for s in aws_subnet.public : s.id]

  tags = { Name = local.name }
}

/*
 * The password is generated, never chosen.
 *
 * A password a person picked is a password that is also in a chat message, a
 * ticket, or somebody's notes. This one exists in exactly two places: the
 * Terraform state, which is why the state lives in an encrypted S3 bucket, and
 * Secrets Manager, which is where the task reads it from.
 *
 * The excluded characters are RDS's rule rather than ours: it refuses /, @, "
 * and spaces in a master password.
 */
resource "random_password" "db" {
  length           = 32
  special          = true
  override_special = "!#$%&*()-_=+[]{}<>:?"
}

resource "aws_secretsmanager_secret" "db" {
  name        = "${local.name}/database"
  description = "Postgres master credentials and connection string for ${local.name}."

  /*
   * Seven days rather than the default thirty.
   *
   * A deleted secret is held for a recovery window before it is really gone,
   * and during that window its name cannot be reused - so a destroy followed
   * by an apply fails for a month on the default. Seven is the minimum AWS
   * allows and is the right trade for an account built to be torn down.
   */
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "db" {
  secret_id = aws_secretsmanager_secret.db.id

  /*
   * The whole connection string, not only the password.
   *
   * The API reads DATABASE_URL and nothing else. Assembling it from five
   * separate secrets in the task definition means five places for a typo and
   * a service that fails to start with a message about authentication.
   */
  secret_string = jsonencode({
    username = aws_db_instance.main.username
    password = random_password.db.result
    host     = aws_db_instance.main.address
    port     = aws_db_instance.main.port
    database = aws_db_instance.main.db_name
    url = format(
      "postgresql://%s:%s@%s:%d/%s",
      aws_db_instance.main.username,
      urlencode(random_password.db.result),
      aws_db_instance.main.address,
      aws_db_instance.main.port,
      aws_db_instance.main.db_name,
    )
  })
}

resource "aws_db_instance" "main" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  db_name  = "ai_school"
  username = "ai_school_root"
  password = random_password.db.result

  allocated_storage = var.db_allocated_gb

  /*
   * gp2, not gp3.
   *
   * gp3 is newer and slightly cheaper per gigabyte, which is why it was the
   * first choice. Two things make it the wrong one here. AWS documents the
   * free tier as twenty gigabytes of gp2 specifically, so gp3 was a small
   * optimisation that risked the much larger saving. And capacity for gp3 on
   * a burstable instance class is thinner: the first apply failed with
   * InsufficientDBInstanceCapacity naming gp3 and db.t4g.micro together.
   */
  storage_type      = "gp2"
  storage_encrypted = true

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]

  /*
   * Not reachable from the internet, even though its subnet is public.
   *
   * "Public subnet" means the subnet has a route to an internet gateway. It
   * does not mean every instance in it gets a public address, and this one
   * does not. Combined with the security group in security.tf, the only thing
   * that can open a connection is the API task.
   */
  publicly_accessible = false

  # Single AZ. Multi-AZ doubles the cost and is S1-INF-06's job.
  multi_az = false

  backup_retention_period = 7
  backup_window           = "18:30-19:00" # midnight IST, when no school is using it
  maintenance_window      = "sun:19:30-sun:20:30"

  auto_minor_version_upgrade = true

  /*
   * Built to be destroyable, which is right here and wrong in production.
   *
   * No deletion protection, no final snapshot, and changes applied at once
   * rather than in a maintenance window. Each of those is a safety net that
   * only gets in the way while there is nothing to lose. S1-INF-06 inverts all
   * three, and the day a school's data lands here is the day that stops being
   * optional.
   */
  deletion_protection = false
  skip_final_snapshot = true
  apply_immediately   = true

  tags = { Name = local.name }
}
