/*
 * The LMS on its own (S4-OPS-20, ADR-0025): learn-api and the marketplace
 * site as their own ECS services, images and hosts, so an LMS release never
 * puts the school API at risk and the reverse.
 *
 * What they share with the school product is what ADR-0025 says they share:
 * the database, the signing keys, the uploads bucket, the cluster, the
 * private subnets - and the load balancer, which routes by host name. That
 * last one is a cost decision: a second ALB is ~$20 a month for nothing a
 * host rule does not already do.
 *
 *   learn_domain        the marketplace site       -> marketplace service
 *   api.<learn_domain>  learn-api                  -> learn-api service
 *   anything else       the school API, unchanged  -> api service
 *
 * Nothing here exists until var.learn_domain is set (local.learn).
 */

locals {
  learn          = var.learn_domain != null
  learn_api_host = local.learn ? "api.${var.learn_domain}" : null
  learn_count    = local.learn ? 1 : 0

  # The school API's LMS_ON_LEARN_API (ecs.tf): off until learn-api serves.
  lms_on_learn_api = local.learn ? "true" : "false"

  # apps/learn/Dockerfile: all three are required in production. The site
  # reaches learn-api by its public name, never the school API.
  marketplace_environment = local.learn ? [
    { name = "MARKETPLACE_ORIGIN", value = "https://${var.learn_domain}" },
    { name = "API_URL", value = "https://${local.learn_api_host}" },
    { name = "MARKETPLACE_NAME", value = var.marketplace_name },
  ] : []
}

# ------------------------------------------------------------ repositories

# Its own repositories: a learn-api push cannot replace the school API's
# image, and the workflow that pushes them is a separate one.
resource "aws_ecr_repository" "learn_api" {
  count                = local.learn_count
  name                 = "${local.name}/learn-api"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = false

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = { Name = "${local.name}-learn-api" }
}

resource "aws_ecr_repository" "marketplace" {
  count                = local.learn_count
  name                 = "${local.name}/marketplace"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = false

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = { Name = "${local.name}-marketplace" }
}

# The running image and nine to roll back to, as for the API.
resource "aws_ecr_lifecycle_policy" "learn" {
  for_each = local.learn ? {
    learn_api   = aws_ecr_repository.learn_api[0].name
    marketplace = aws_ecr_repository.marketplace[0].name
  } : {}

  repository = each.value
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last ten images: the current one and nine rollbacks."
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_cloudwatch_log_group" "learn_api" {
  count             = local.learn_count
  name              = "/ecs/${local.name}/learn-api"
  retention_in_days = var.log_retention_days
  tags              = { Name = "${local.name}-learn-api" }
}

resource "aws_cloudwatch_log_group" "marketplace" {
  count             = local.learn_count
  name              = "/ecs/${local.name}/marketplace"
  retention_in_days = var.log_retention_days
  tags              = { Name = "${local.name}-marketplace" }
}

# ------------------------------------------------------------- certificate

/*
 * Both names on one certificate, attached to the existing HTTPS listener
 * beside the school API's. The listener picks a certificate by SNI, so a
 * school's app still gets the API's.
 */
resource "aws_acm_certificate" "learn" {
  count                     = local.learn_count
  domain_name               = var.learn_domain
  subject_alternative_names = [local.learn_api_host]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }

  tags = { Name = "${local.name}-learn" }
}

/*
 * Two validation records, one per name. count over a known two rather than a
 * for_each over domain_validation_options, whose keys are unknown until
 * apply (see load-balancer.tf).
 */
locals {
  learn_validations = local.learn ? [
    for name in [var.learn_domain, local.learn_api_host] :
    one([for o in aws_acm_certificate.learn[0].domain_validation_options : o if o.domain_name == name])
  ] : []
}

resource "aws_route53_record" "learn_acm_validation" {
  count = local.learn && var.learn_route53_zone_id != null ? 2 : 0

  zone_id         = var.learn_route53_zone_id
  name            = local.learn_validations[count.index].resource_record_name
  type            = local.learn_validations[count.index].resource_record_type
  ttl             = 300
  records         = [local.learn_validations[count.index].resource_record_value]
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "learn" {
  count           = local.learn_count
  certificate_arn = aws_acm_certificate.learn[0].arn

  validation_record_fqdns = (
    var.learn_route53_zone_id == null
    ? [for v in local.learn_validations : v.resource_record_name]
    : aws_route53_record.learn_acm_validation[*].fqdn
  )
}

resource "aws_lb_listener_certificate" "learn" {
  count           = local.learn_count
  listener_arn    = aws_lb_listener.https.arn
  certificate_arn = aws_acm_certificate_validation.learn[0].certificate_arn
}

# ----------------------------------------------------------------- routing

resource "aws_lb_target_group" "learn_api" {
  count       = local.learn_count
  name        = "${local.name}-learn-api"
  port        = 3001
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.main.id

  # The same liveness probe as the school API: learn-api serves the shared
  # core's health route (S4-API-30).
  health_check {
    path                = "/healthz"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  deregistration_delay = 30
  tags                 = { Name = "${local.name}-learn-api" }
}

resource "aws_lb_target_group" "marketplace" {
  count       = local.learn_count
  name        = "${local.name}-marketplace"
  port        = 3200
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.main.id

  /*
   * robots.txt is drawn by the site itself and asks the API nothing, so it
   * says the Next server is serving without failing every task when learn-api
   * blips - the same reasoning as the API's /healthz.
   */
  health_check {
    path                = "/robots.txt"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  deregistration_delay = 30
  tags                 = { Name = "${local.name}-marketplace" }
}

resource "aws_lb_listener_rule" "learn_api" {
  count        = local.learn_count
  listener_arn = aws_lb_listener.https.arn
  priority     = 10

  condition {
    host_header {
      values = [local.learn_api_host]
    }
  }

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.learn_api[0].arn
  }
}

resource "aws_lb_listener_rule" "marketplace" {
  count        = local.learn_count
  listener_arn = aws_lb_listener.https.arn
  priority     = 20

  condition {
    host_header {
      values = [var.learn_domain]
    }
  }

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.marketplace[0].arn
  }
}

resource "aws_route53_record" "learn" {
  for_each = local.learn && var.learn_route53_zone_id != null ? toset([var.learn_domain, local.learn_api_host]) : toset([])

  zone_id = var.learn_route53_zone_id
  name    = each.value
  type    = "A"

  alias {
    name                   = aws_lb.api.dns_name
    zone_id                = aws_lb.api.zone_id
    evaluate_target_health = true
  }
}

# --------------------------------------------------------- security groups

/*
 * learn-api runs in the API's security group: it reaches the same database
 * and Redis, which admit that group and no other. It needs the load balancer
 * on its own port as well.
 */
resource "aws_vpc_security_group_ingress_rule" "api_from_alb_learn" {
  count                        = local.learn_count
  security_group_id            = aws_security_group.api.id
  description                  = "learn-api, from the load balancer only."
  from_port                    = 3001
  to_port                      = 3001
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.alb.id
}

resource "aws_vpc_security_group_egress_rule" "alb_to_learn_api" {
  count                        = local.learn_count
  security_group_id            = aws_security_group.alb.id
  description                  = "To the learn-api tasks, on their port only."
  from_port                    = 3001
  to_port                      = 3001
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.api.id
}

/*
 * The site has a group of its own and is admitted to nothing: it calls
 * learn-api by its public name, through NAT and the load balancer, as any
 * client does - so it holds no database credential and no path to one.
 */
resource "aws_security_group" "marketplace" {
  count       = local.learn_count
  name        = "${local.name}-marketplace"
  description = "The marketplace site tasks. Private subnets, no public address, no database access."
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "${local.name}-marketplace" }
}

resource "aws_vpc_security_group_ingress_rule" "marketplace_from_alb" {
  count                        = local.learn_count
  security_group_id            = aws_security_group.marketplace[0].id
  description                  = "From the load balancer only."
  from_port                    = 3200
  to_port                      = 3200
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.alb.id
}

resource "aws_vpc_security_group_egress_rule" "marketplace_all" {
  count             = local.learn_count
  security_group_id = aws_security_group.marketplace[0].id
  description       = "learn-api by its public name, ECR and CloudWatch - via NAT."
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "alb_to_marketplace" {
  count                        = local.learn_count
  security_group_id            = aws_security_group.alb.id
  description                  = "To the marketplace tasks, on their port only."
  from_port                    = 3200
  to_port                      = 3200
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.marketplace[0].id
}

# ------------------------------------------------------------------- tasks

resource "aws_ecs_task_definition" "learn_api" {
  count                    = local.learn_count
  family                   = "${local.name}-learn-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.learn_task_cpu
  memory                   = var.learn_task_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([{
    name      = "learn-api"
    image     = "${aws_ecr_repository.learn_api[0].repository_url}:${var.learn_api_image_tag}"
    essential = true

    portMappings = [{ containerPort = 3001, protocol = "tcp" }]

    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "LEARN_API_PORT", value = "3001" },
      { name = "AWS_REGION", value = var.region },
      { name = "UPLOADS_BUCKET", value = aws_s3_bucket.uploads.bucket },
      { name = "MARKETPLACE_ORIGIN", value = "https://${var.learn_domain}" },
      # One hop: the load balancer, exactly as for the API.
      { name = "TRUST_PROXY_HOPS", value = "1" },
    ]

    # The school API's secrets: one database, one set of signing keys - a
    # token either service issues is good on the other (ADR-0025).
    secrets = [
      { name = "REDIS_URL", valueFrom = "${aws_secretsmanager_secret.redis.arn}:url::" },
      { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.db.arn}:app_url::" },
      { name = "AUTH_JWT_PRIVATE_KEY", valueFrom = "${aws_secretsmanager_secret.jwt.arn}:private::" },
      { name = "AUTH_JWT_PUBLIC_KEY", valueFrom = "${aws_secretsmanager_secret.jwt.arn}:public::" },
      { name = "MUX_TOKEN_ID", valueFrom = "${aws_secretsmanager_secret.mux.arn}:token_id::" },
      { name = "MUX_TOKEN_SECRET", valueFrom = "${aws_secretsmanager_secret.mux.arn}:token_secret::" },
      { name = "MUX_WEBHOOK_SECRET", valueFrom = "${aws_secretsmanager_secret.mux.arn}:webhook_secret::" },
      { name = "MUX_SIGNING_KEY_ID", valueFrom = "${aws_secretsmanager_secret.mux.arn}:signing_key_id::" },
      { name = "MUX_SIGNING_KEY_PRIVATE", valueFrom = "${aws_secretsmanager_secret.mux.arn}:signing_key_private::" },
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.learn_api[0].name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "learn-api"
      }
    }
  }])

  tags = { Name = "${local.name}-learn-api" }
}

resource "aws_ecs_task_definition" "marketplace" {
  count                    = local.learn_count
  family                   = "${local.name}-marketplace"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.learn_task_cpu
  memory                   = var.learn_task_memory
  # Pulls its image and writes logs; holds no secret and needs no task role.
  execution_role_arn = aws_iam_role.execution.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([{
    name      = "marketplace"
    image     = "${aws_ecr_repository.marketplace[0].repository_url}:${var.marketplace_image_tag}"
    essential = true

    portMappings = [{ containerPort = 3200, protocol = "tcp" }]

    environment = local.marketplace_environment

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.marketplace[0].name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "marketplace"
      }
    }
  }])

  tags = { Name = "${local.name}-marketplace" }
}

# ---------------------------------------------------------------- services

# Shaped like the API's service (ecs.tf): private, rolling, circuit-broken,
# and Terraform owns the revision - deploying is an apply with a new sha.
resource "aws_ecs_service" "learn_api" {
  count           = local.learn_count
  name            = "learn-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.learn_api[0].arn
  desired_count   = var.learn_api_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = [for s in aws_subnet.private : s.id]
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.learn_api[0].arn
    container_name   = "learn-api"
    container_port   = 3001
  }

  health_check_grace_period_seconds  = 60
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  propagate_tags = "SERVICE"
  depends_on     = [aws_lb_listener_rule.learn_api]
  tags           = { Name = "${local.name}-learn-api" }
}

resource "aws_ecs_service" "marketplace" {
  count           = local.learn_count
  name            = "marketplace"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.marketplace[0].arn
  desired_count   = var.marketplace_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = [for s in aws_subnet.private : s.id]
    security_groups  = [aws_security_group.marketplace[0].id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.marketplace[0].arn
    container_name   = "marketplace"
    container_port   = 3200
  }

  health_check_grace_period_seconds  = 60
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  propagate_tags = "SERVICE"
  depends_on     = [aws_lb_listener_rule.marketplace]
  tags           = { Name = "${local.name}-marketplace" }
}

# ------------------------------------------------------------------ alarms

/*
 * Who hears when the LMS is unwell: the same address as the budget alarm.
 * SNS asks it to confirm the subscription once, by email, after the first
 * apply - until somebody clicks that link, the alarms fire into nothing.
 */
resource "aws_sns_topic" "learn_alarms" {
  count = local.learn_count
  name  = "${local.name}-learn-alarms"
}

resource "aws_sns_topic_subscription" "learn_alarms_email" {
  count     = local.learn_count
  topic_arn = aws_sns_topic.learn_alarms[0].arn
  protocol  = "email"
  endpoint  = var.alert_email
}

locals {
  # One entry per LMS service: its target group and its ECS service.
  learn_services = local.learn ? {
    learn-api = {
      target_group = aws_lb_target_group.learn_api[0].arn_suffix
      service      = aws_ecs_service.learn_api[0].name
    }
    marketplace = {
      target_group = aws_lb_target_group.marketplace[0].arn_suffix
      service      = aws_ecs_service.marketplace[0].name
    }
  } : {}
}

# More than ten 5xx answers in five minutes: something is failing for people,
# not one unlucky request.
resource "aws_cloudwatch_metric_alarm" "learn_5xx" {
  for_each = local.learn_services

  alarm_name          = "${local.name}-${each.key}-5xx"
  alarm_description   = "${each.key} answered with server errors (S4-OPS-20)."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 10
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = each.value.target_group
  }
  alarm_actions = [aws_sns_topic.learn_alarms[0].arn]
  ok_actions    = [aws_sns_topic.learn_alarms[0].arn]
}

# A task the load balancer has given up on, for ten minutes - longer than a
# deployment's replacement takes.
resource "aws_cloudwatch_metric_alarm" "learn_unhealthy" {
  for_each = local.learn_services

  alarm_name          = "${local.name}-${each.key}-unhealthy"
  alarm_description   = "${each.key} has a task failing its health check (S4-OPS-20)."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 10
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = each.value.target_group
  }
  alarm_actions = [aws_sns_topic.learn_alarms[0].arn]
  ok_actions    = [aws_sns_topic.learn_alarms[0].arn]
}

# Sustained CPU: the sign that two of the smallest tasks are no longer enough.
resource "aws_cloudwatch_metric_alarm" "learn_cpu" {
  for_each = local.learn_services

  alarm_name          = "${local.name}-${each.key}-cpu"
  alarm_description   = "${each.key} has run above 80% CPU for fifteen minutes (S4-OPS-20)."
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions = {
    ClusterName = aws_ecs_cluster.main.name
    ServiceName = each.value.service
  }
  alarm_actions = [aws_sns_topic.learn_alarms[0].arn]
  ok_actions    = [aws_sns_topic.learn_alarms[0].arn]
}

# --------------------------------------------------------------- dashboard

/*
 * One page for the LMS: requests, server errors, latency and healthy tasks
 * per service from the load balancer, and CPU and memory from ECS. Free up to
 * three dashboards per account.
 */
resource "aws_cloudwatch_dashboard" "learn" {
  count          = local.learn_count
  dashboard_name = "${local.name}-learn"

  dashboard_body = jsonencode({
    widgets = flatten([
      for i, name in keys(local.learn_services) : [
        {
          type   = "metric"
          x      = 0
          y      = i * 6
          width  = 12
          height = 6
          properties = {
            title  = "${name}: requests and server errors"
            region = var.region
            stat   = "Sum"
            period = 300
            metrics = [
              ["AWS/ApplicationELB", "RequestCount", "LoadBalancer", aws_lb.api.arn_suffix, "TargetGroup", local.learn_services[name].target_group],
              [".", "HTTPCode_Target_5XX_Count", ".", ".", ".", "."],
            ]
          }
        },
        {
          type   = "metric"
          x      = 12
          y      = i * 6
          width  = 12
          height = 6
          properties = {
            title  = "${name}: latency p95, healthy tasks, CPU and memory"
            region = var.region
            period = 300
            metrics = [
              ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", aws_lb.api.arn_suffix, "TargetGroup", local.learn_services[name].target_group, { stat = "p95" }],
              [".", "HealthyHostCount", ".", ".", ".", ".", { stat = "Minimum" }],
              ["AWS/ECS", "CPUUtilization", "ClusterName", aws_ecs_cluster.main.name, "ServiceName", local.learn_services[name].service, { stat = "Average" }],
              [".", "MemoryUtilization", ".", ".", ".", ".", { stat = "Average" }],
            ]
          }
        },
      ]
    ])
  })
}
