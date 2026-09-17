/*
 * Where the API runs, and mostly does not.
 *
 * The cluster, the task definition and the service all exist. The service runs
 * `api_desired_count` tasks, which defaults to zero, so all of this costs
 * nothing until somebody decides otherwise. That is the single variable
 * standing between this account and a bill.
 */

resource "aws_ecr_repository" "api" {
  name                 = "${local.name}/api"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  force_delete = true

  tags = { Name = "${local.name}-api" }
}

/*
 * Two images kept, the rest expired.
 *
 * Free to 500 MB, and a repository that keeps every build passes that in a
 * few weeks. Two is the current one and the one to roll back to.
 */
resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last two images: the current one and the rollback."
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 2
      }
      action = { type = "expire" }
    }]
  })
}

resource "aws_ecs_cluster" "main" {
  name = local.name

  setting {
    name  = "containerInsights"
    value = "disabled" # Costs per metric, and there is nothing running to observe.
  }

  tags = { Name = local.name }
}

/*
 * Seven days of logs.
 *
 * Free to 5 GB, and the default is to keep logs forever - which is the quiet
 * way a CloudWatch bill grows in an account nobody is watching. Seven days is
 * what a development account needs; the retention a real deployment needs is
 * S1-INF-06's, along with everything else that changes when a school's data
 * lands here.
 *
 * This group is the whole of log shipping. The API writes one JSON object per
 * event to stdout, the awslogs driver below puts it here, and CloudWatch Logs
 * Insights parses the fields natively - so `filter requestId = "..."` works
 * with no agent, no sidecar and nothing else to pay for or keep running.
 */
resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/${local.name}/api"
  retention_in_days = 7

  tags = { Name = "${local.name}-api" }
}

# ------------------------------------------------------------------- roles

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

/*
 * Two roles, and the split is the point.
 *
 * The execution role belongs to the ECS agent: it pulls the image, reads the
 * secret to inject, and writes the log stream. The task role belongs to the
 * application: it is what the API's own code can do. Merging them would hand
 * running application code the ability to read every secret it is configured
 * with, which is exactly what it must not have.
 */
resource "aws_iam_role" "execution" {
  name               = "${local.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution_managed" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

/*
 * One secret, by ARN.
 *
 * Not secretsmanager:GetSecretValue on "*". The execution role exists to
 * inject this database URL and has no business reading anything else that
 * lands in this account later.
 */
data "aws_iam_policy_document" "execution_secret" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.db.arn]
  }
}

resource "aws_iam_role_policy" "execution_secret" {
  name   = "read-database-secret"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secret.json
}

resource "aws_iam_role" "task" {
  name               = "${local.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

/*
 * What the application itself may do: objects in its own bucket, and nothing
 * else. Not s3:* and not every bucket in the account - a bug in file upload
 * should not be able to reach the Terraform state bucket sitting beside it.
 */
data "aws_iam_policy_document" "task_uploads" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.uploads.arn}/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.uploads.arn]
  }
}

resource "aws_iam_role_policy" "task_uploads" {
  name   = "uploads-bucket"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task_uploads.json
}

# ------------------------------------------------------------------- the task

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"

  # The smallest Fargate size there is: about $9/month per running task.
  cpu    = 256
  memory = 512

  execution_role_arn = aws_iam_role.execution.arn
  task_role_arn      = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    # Graviton. Cheaper than x86 for the same work, and the API is TypeScript,
    # so nothing in it cares which architecture it runs on.
    cpu_architecture = "ARM64"
  }

  container_definitions = jsonencode([{
    name      = "api"
    image     = "${aws_ecr_repository.api.repository_url}:latest"
    essential = true

    portMappings = [{
      containerPort = 3000
      protocol      = "tcp"
    }]

    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "PORT", value = "3000" },
      { name = "AWS_REGION", value = var.region },
      { name = "UPLOADS_BUCKET", value = aws_s3_bucket.uploads.bucket },
    ]

    /*
     * The password is injected, never templated.
     *
     * `secrets` makes ECS read the value at launch and hand it to the
     * container as an environment variable. Putting it in `environment` would
     * write it into the task definition, which is readable by anybody with
     * console access and is kept as a numbered revision forever.
     */
    secrets = [{
      name      = "DATABASE_URL"
      valueFrom = "${aws_secretsmanager_secret.db.arn}:url::"
    }]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.api.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "api"
      }
    }
  }])

  tags = { Name = "${local.name}-api" }
}

resource "aws_ecs_service" "api" {
  name            = "api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.api_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = [for s in aws_subnet.public : s.id]
    security_groups = [aws_security_group.api.id]

    /*
     * A public address, because there is no NAT Gateway.
     *
     * Without one the task cannot reach ECR to pull its own image and would
     * fail to start with a message about the registry being unreachable. The
     * security group in security.tf has no inbound rule, so the address is
     * routable and nothing answers on it.
     */
    assign_public_ip = true
  }

  /*
   * The image tag is `latest` and the deployment pipeline will push over it,
   * so the task definition's revision changes without this file changing.
   * Ignoring desired_count as well would be wrong: that one is set here on
   * purpose and is the cost control.
   */
  lifecycle {
    ignore_changes = [task_definition]
  }

  tags = { Name = "${local.name}-api" }
}
