/*
 * Migrations, run by hand as a one-off task inside the VPC - infra/dev/
 * migrate.tf explains why there is nowhere else to run them from and why it
 * is not wired into a deployment.
 *
 * Here the task runs in a private subnet with no public address, and it runs
 * the same commit as the API: the image tag is the same variable. Applying a
 * new api_image_tag and then running this is how a schema change ships.
 *
 * Order matters in production in a way it does not in dev. Migrations here
 * must be backwards-compatible with the build already running, because two
 * tasks of the old build are serving schools while this runs.
 */

resource "aws_cloudwatch_log_group" "migrate" {
  name              = "/ecs/${local.name}/migrate"
  retention_in_days = var.log_retention_days

  tags = { Name = "${local.name}-migrate" }
}

resource "aws_ecs_task_definition" "migrate" {
  family                   = "${local.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"

  cpu    = 256
  memory = 512

  execution_role_arn = aws_iam_role.execution.arn
  task_role_arn      = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([{
    name      = "migrate"
    image     = local.api_image
    essential = true

    # bootstrap: create or refresh campus_os_app with the secret's password,
    # then apply migrations. Idempotent. See infra/dev/migrate.tf.
    command = ["node", "migrate/dist/cli.js", "bootstrap"]

    environment = [
      { name = "NODE_ENV", value = "production" },
    ]

    secrets = [
      {
        name      = "DATABASE_MIGRATION_URL"
        valueFrom = "${aws_secretsmanager_secret.db.arn}:url::"
      },
      {
        name      = "APP_DATABASE_PASSWORD"
        valueFrom = "${aws_secretsmanager_secret.db.arn}:app_password::"
      },
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.migrate.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "migrate"
      }
    }
  }])

  tags = { Name = "${local.name}-migrate" }
}
