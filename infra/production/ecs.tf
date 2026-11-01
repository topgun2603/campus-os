/*
 * The API: the same image, the same task shape and the same Fargate as
 * infra/dev/ecs.tf, in private subnets behind the load balancer.
 *
 * What differs is how a build gets to run. Dev's task definition points at
 * :latest and ignores revisions pushed from outside Terraform. Here the
 * repository's tags are immutable, the task definition names one commit sha,
 * and Terraform owns the revision - so the plan for a deployment says exactly
 * which commit replaces which, and nothing changes what runs without one.
 */

/*
 * This account's own repository. Production does not pull from dev's.
 *
 * A cross-account pull would work, and would also mean a credential in the
 * development account could replace what production runs. Separate accounts
 * are only separate if neither can write into the other.
 */
resource "aws_ecr_repository" "api" {
  name = "${local.name}/api"

  # A sha tag, once pushed, always means that image. Nobody can push a
  # different build under the tag a running task definition names.
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  # Not force_delete: the repository holds the images the running service and
  # its rollbacks depend on.
  force_delete = false

  tags = { Name = "${local.name}-api" }
}

/*
 * Ten images: the running one and nine to roll back to. At ~450 MB each that
 * is about 4.5 GB, or $0.45 a month - cheap insurance for "go back to last
 * Tuesday's build" being one apply.
 */
resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last ten images: the current one and nine rollbacks."
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}

resource "aws_ecs_cluster" "main" {
  name = local.name

  /*
   * Off, as in dev, though for a different reason: here there is something to
   * observe, but Container Insights bills per metric and the API already ships
   * structured logs with requestId and traceId to CloudWatch. Turn it on when
   * a dashboard is actually wanted.
   */
  setting {
    name  = "containerInsights"
    value = "disabled"
  }

  tags = { Name = local.name }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/${local.name}/api"
  retention_in_days = var.log_retention_days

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

# The execution role (the ECS agent) and the task role (the application),
# split for the reason given in infra/dev/ecs.tf.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution_managed" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secret" {
  statement {
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      aws_secretsmanager_secret.db.arn,
      aws_secretsmanager_secret.jwt.arn,
      aws_secretsmanager_secret.mux.arn,
      aws_secretsmanager_secret.redis.arn,
    ]
  }
}

resource "aws_iam_role_policy" "execution_secret" {
  name   = "read-database-and-jwt-secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secret.json
}

resource "aws_iam_role" "task" {
  name               = "${local.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

data "aws_iam_policy_document" "task_uploads" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.uploads.arn}/*"]
  }

  # Not for listing. Without it S3 answers a GET for a missing key with 403
  # rather than 404, and the API (services/api/src/storage/s3-file-store.ts)
  # could no longer tell "no photograph" from "not allowed".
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

locals {
  api_image = "${aws_ecr_repository.api.repository_url}:${var.api_image_tag}"
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"

  cpu    = var.api_cpu
  memory = var.api_memory

  execution_role_arn = aws_iam_role.execution.arn
  task_role_arn      = aws_iam_role.task.arn

  # X86_64 to match the image CI builds. See infra/dev/ecs.tf for why it is
  # not Graviton yet.
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([{
    name      = "api"
    image     = local.api_image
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

      /*
       * One hop, and here it is true: the load balancer is the one proxy
       * in front of the task. The API skips exactly this many entries from
       * the right of X-Forwarded-For to find the caller, so audit_event
       * records the parent's address rather than the ALB's. See the long
       * note in infra/dev/ecs.tf before ever raising it.
       */
      { name = "TRUST_PROXY_HOPS", value = "1" },

      # Once learn-api serves the LMS in this account (learn.tf), the school
      # API stops registering the LMS routes (S4-API-30): one service each.
      { name = "LMS_ON_LEARN_API", value = local.lms_on_learn_api },
    ]

    # Injected at launch by ECS, never templated into the task definition.
    secrets = [
      {
        # The chat socket's adapter: events cross the API tasks through it.
        name      = "REDIS_URL"
        valueFrom = "${aws_secretsmanager_secret.redis.arn}:url::"
      },
      {
        # app_url: the role subject to row level security. Never `url`.
        name      = "DATABASE_URL"
        valueFrom = "${aws_secretsmanager_secret.db.arn}:app_url::"
      },
      {
        name      = "AUTH_JWT_PRIVATE_KEY"
        valueFrom = "${aws_secretsmanager_secret.jwt.arn}:private::"
      },
      {
        name      = "AUTH_JWT_PUBLIC_KEY"
        valueFrom = "${aws_secretsmanager_secret.jwt.arn}:public::"
      },
      # Mux, see video.tf. Empty until set by hand: video answers 503, the
      # rest of the API runs.
      {
        name      = "MUX_TOKEN_ID"
        valueFrom = "${aws_secretsmanager_secret.mux.arn}:token_id::"
      },
      {
        name      = "MUX_TOKEN_SECRET"
        valueFrom = "${aws_secretsmanager_secret.mux.arn}:token_secret::"
      },
      {
        name      = "MUX_WEBHOOK_SECRET"
        valueFrom = "${aws_secretsmanager_secret.mux.arn}:webhook_secret::"
      },
      {
        name      = "MUX_SIGNING_KEY_ID"
        valueFrom = "${aws_secretsmanager_secret.mux.arn}:signing_key_id::"
      },
      {
        name      = "MUX_SIGNING_KEY_PRIVATE"
        valueFrom = "${aws_secretsmanager_secret.mux.arn}:signing_key_private::"
      },
    ]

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

  /*
   * Private subnets, no public address. Outbound goes through NAT; inbound
   * comes only from the load balancer's security group. ECS spreads tasks
   * across the subnets it is given, so two tasks land in two zones.
   */
  network_configuration {
    subnets          = [for s in aws_subnet.private : s.id]
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3000
  }

  # Time for Nest to boot before the first failed health check counts.
  health_check_grace_period_seconds = 60

  /*
   * A deployment brings up the new tasks before stopping the old ones, and
   * if the new ones never become healthy ECS stops trying and puts the
   * previous task definition back. A bad image costs a failed deployment,
   * not an outage.
   */
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  propagate_tags = "SERVICE"

  /*
   * No ignore_changes on task_definition, unlike dev. Terraform owns the
   * revision here: the image tag is a variable, and a deployment is an
   * apply. desired_count is not ignored either - it is the variable that
   * says how many tasks there should be, until a scaling policy exists.
   */

  # The target group must be attached to a listener before a service can
  # register tasks into it.
  depends_on = [aws_lb_listener.https]

  tags = { Name = "${local.name}-api" }
}
