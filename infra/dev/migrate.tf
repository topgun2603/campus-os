/*
 * Migrations, run from inside the VPC because there is nowhere else to run
 * them from.
 *
 * The database is not publicly accessible and its security group admits the
 * API's security group and no CIDR at all - deliberately, and security.tf
 * explains why. The consequence is that `pnpm db:migrate` from a laptop and a
 * migration step in GitHub Actions are both impossible, and the only place
 * that can reach Postgres is a task in this VPC.
 *
 * So: the same image as the API, the same commit, the same SQL files, with a
 * different command. Run it by hand before a deployment that needs it:
 *
 *   aws ecs run-task \
 *     --cluster ai-school-dev \
 *     --task-definition ai-school-dev-migrate \
 *     --launch-type FARGATE \
 *     --network-configuration 'awsvpcConfiguration={subnets=[...],securityGroups=[...],assignPublicIp=ENABLED}'
 *
 * infra/README.md has the command with the ids filled in. It is not wired
 * into a deployment pipeline on purpose: a migration that runs itself on
 * every deploy is a migration that runs during an incident, and the schema of
 * a school's records is not something to apply without somebody watching.
 */

resource "aws_cloudwatch_log_group" "migrate" {
  name              = "/ecs/${local.name}/migrate"
  retention_in_days = 7

  tags = { Name = "${local.name}-migrate" }
}

/*
 * The owner credential, not the application's.
 *
 * The API connects as a role that owns nothing and is subject to every row
 * level security policy. Migrations need DDL, so they connect as the master
 * user - which is exactly the credential that bypasses RLS, and exactly why
 * the API must never be given it. Two different variables reading from two
 * different keys of the same secret is what keeps that separation legible.
 */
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
    # Must match the API's, because it is the same image. See ecs.tf for why
    # it is not Graviton.
    cpu_architecture = "X86_64"
  }

  container_definitions = jsonencode([{
    name      = "migrate"
    image     = "${aws_ecr_repository.api.repository_url}:latest"
    essential = true

    # The other entry point in the same image. Dockerfile explains why they
    # are not two images.
    command = ["node", "migrate/dist/cli.js", "up"]

    environment = [
      { name = "NODE_ENV", value = "production" },
    ]

    secrets = [{
      name      = "DATABASE_MIGRATION_URL"
      valueFrom = "${aws_secretsmanager_secret.db.arn}:url::"
    }]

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
