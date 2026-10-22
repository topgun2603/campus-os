/*
 * The way in: an internet-facing Application Load Balancer in the public
 * subnets, terminating TLS, forwarding to the API tasks in the private ones.
 *
 * About $17.50 a month for the hour charge in ap-south-1, plus LCUs - a few
 * dollars at a single school's traffic. It is the other half of the ~$60 that
 * infra/dev saved by not having one.
 */

# ------------------------------------------------------------- certificate

/*
 * Issued by ACM, free, and renewed by ACM for as long as the validation
 * record stays in DNS. Delete that CNAME and the certificate quietly fails
 * to renew thirteen months later - which is why the README says to leave it.
 */
resource "aws_acm_certificate" "api" {
  domain_name       = var.api_domain
  validation_method = "DNS"

  # A replacement is issued before the old one is removed, so changing the
  # name does not leave the listener without a certificate for the gap.
  lifecycle {
    create_before_destroy = true
  }

  tags = { Name = "${local.name}-api" }
}

/*
 * One name on the certificate, so exactly one validation record. The Route
 * 53 record below and the output for adding it by hand both read it from
 * here.
 *
 * count rather than a for_each over domain_validation_options, which is the
 * pattern most examples use: its keys come from the certificate, and a key
 * that is unknown until apply is a plan that fails. Whether the record exists
 * depends only on a variable, so that is what decides it.
 */
locals {
  acm_validation = one(aws_acm_certificate.api.domain_validation_options)
}

resource "aws_route53_record" "acm_validation" {
  count = var.route53_zone_id == null ? 0 : 1

  zone_id         = var.route53_zone_id
  name            = local.acm_validation.resource_record_name
  type            = local.acm_validation.resource_record_type
  ttl             = 300
  records         = [local.acm_validation.resource_record_value]
  allow_overwrite = true
}

/*
 * Waits until ACM says ISSUED. The HTTPS listener depends on this, because a
 * listener cannot be created with a certificate that is still pending.
 *
 * With Route 53 that takes a couple of minutes. Without it, the record has to
 * be added by hand first - see the two-step apply in the README - or this
 * waits out its timeout and fails.
 */
resource "aws_acm_certificate_validation" "api" {
  certificate_arn = aws_acm_certificate.api.arn

  validation_record_fqdns = (
    var.route53_zone_id == null
    ? [local.acm_validation.resource_record_name]
    : aws_route53_record.acm_validation[*].fqdn
  )
}

# ------------------------------------------------------------ load balancer

resource "aws_lb" "api" {
  name               = "${local.name}-api"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = [for s in aws_subnet.public : s.id]

  /*
   * Malformed headers are dropped at the edge rather than handed to Nest.
   * Request smuggling relies on a proxy and an application disagreeing about
   * where a header ends; this removes the disagreement.
   */
  drop_invalid_header_fields = true

  # Production: `terraform destroy` stops here rather than taking the
  # address every school's app is configured with.
  enable_deletion_protection = true

  # Long enough for a slow report export; the default 60 cuts those off.
  # The API's keep-alive must stay above this - see server-timeouts.ts in
  # services/api, whose test reads this line.
  idle_timeout = 120

  tags = { Name = "${local.name}-api" }
}

/*
 * The target group: tasks by IP, because Fargate in awsvpc mode has an
 * address per task and no instance to register.
 */
resource "aws_lb_target_group" "api" {
  name        = "${local.name}-api"
  port        = 3000
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.main.id

  /*
   * /healthz is the liveness probe in services/api/src/health, version-
   * neutral precisely so that this path does not change when the API moves
   * from v1 to v2. It says the process is serving, not that Postgres is
   * reachable: a readiness check that fails every task when the database
   * blips takes the whole API down to report a problem in one dependency.
   */
  health_check {
    path                = "/healthz"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  # A task being replaced gets thirty seconds to finish what it is doing,
  # not the default five minutes that makes every deployment slow.
  deregistration_delay = 30

  tags = { Name = "${local.name}-api" }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.api.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"

    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.api.arn
  port              = 443
  protocol          = "HTTPS"
  certificate_arn   = aws_acm_certificate_validation.api.certificate_arn

  /*
   * TLS 1.3 and 1.2 only. 1.0 and 1.1 are what an older policy would also
   * accept, and nothing that runs the Flutter apps or a current browser
   * needs them.
   */
  ssl_policy = "ELBSecurityPolicy-TLS13-1-2-2021-06"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

/*
 * The API's own name, pointed at the load balancer - only when the zone is in
 * Route 53. Otherwise it is a CNAME at whoever holds the DNS, to the
 * alb_dns_name output.
 */
resource "aws_route53_record" "api" {
  count = var.route53_zone_id == null ? 0 : 1

  zone_id = var.route53_zone_id
  name    = var.api_domain
  type    = "A"

  alias {
    name                   = aws_lb.api.dns_name
    zone_id                = aws_lb.api.zone_id
    evaluate_target_health = true
  }
}
