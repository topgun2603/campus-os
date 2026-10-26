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
 * Three secrets, by ARN.
 *
 * Not secretsmanager:GetSecretValue on "*". The execution role exists to
 * inject the database URL, the token signing keys and the Mux credentials,
 * and has no business reading anything else that lands in this account later.
 */
data "aws_iam_policy_document" "execution_secret" {
  statement {
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      aws_secretsmanager_secret.db.arn,
      aws_secretsmanager_secret.jwt.arn,
      aws_secretsmanager_secret.mux.arn,
    ]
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

    /*
     * X86_64, and it was ARM64 until S1-INF-08 went to build the image.
     *
     * Graviton is about 20% cheaper per vCPU-hour for the same work and
     * nothing in a TypeScript service cares which architecture it runs on,
     * which is why it was chosen. What that missed is where the image comes
     * from. This repository is private, so GitHub's free arm64 runners are
     * not available to it, and producing an arm64 image from an x86 runner
     * means QEMU - an emulated pnpm install and an emulated tsc, roughly
     * fifteen minutes added to every pull request that touches the API.
     *
     * The saving being given up is exactly zero right now, because
     * api_desired_count is 0. Going back is one line here and one in
     * ci.yml, and is worth doing the day something runs continuously - or
     * the day this repository goes public and the arm runners become free.
     */
    cpu_architecture = "X86_64"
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

      /*
       * Zero hops: there is no proxy in front of this task.
       *
       * Dev has no load balancer. A task gets a public address of its own
       * (see the service below) and anything that reached it would be the
       * socket peer itself, so the socket peer is the caller and that is
       * what the audit trail should record.
       *
       * The API works out a caller's address by walking X-Forwarded-For
       * from the right and skipping exactly this many entries. This number
       * is the count of proxies that are ours. With nothing of ours in
       * front, 1 would mean believing the last entry of a header the
       * caller wrote - so any caller could put any address it liked into
       * audit_event, and walk past the enquiry throttle by changing it.
       * A trail that records an attacker's choice looks right; that is
       * what makes it worse than one that is obviously wrong.
       *
       * production/ecs.tf sets 1, because there the ALB is the socket peer
       * and appends the real client. If dev ever gains a load balancer,
       * this becomes 1 in the same commit that adds it - not before.
       */
      { name = "TRUST_PROXY_HOPS", value = "0" },
    ]

    /*
     * Injected, never templated.
     *
     * `secrets` makes ECS read each value at launch and hand it to the
     * container as an environment variable. Putting them in `environment`
     * would write them into the task definition, which is readable by
     * anybody with console access and is kept as a numbered revision
     * forever.
     *
     * The two JWT entries were missing until S1-INF-08, and their absence
     * was invisible: main.ts refuses to start in production without them, so
     * the task exited immediately - and with desired_count at 0, no task had
     * ever tried.
     */
    secrets = [
      {
        /*
         * app_url, not url.
         *
         * url is the master credential: the owner of every table and a
         * member of rds_superuser, both of which Postgres exempts from row
         * level security. This task definition injected it until S1-INF-08
         * was actually verified, which would have given the API a connection
         * that passes every tenant-isolation test in this repository while
         * enforcing none of them - and the leak would only appear once a
         * second school existed.
         *
         * See database.tf. The role is created by the migrate task's
         * bootstrap command with the matching password.
         */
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
      # Mux, see video.tf. Empty until set by hand, which the API reads as
      # "video not configured" and answers 503 for video alone.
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
