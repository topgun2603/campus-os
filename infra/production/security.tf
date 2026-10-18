/*
 * Three security groups, chained: internet -> load balancer -> API ->
 * database. Each one admits only the group in front of it, by membership
 * rather than by address, so the chain keeps holding when subnets change and
 * cannot be widened by editing a CIDR.
 *
 * In dev the API group has no inbound rule at all, because nothing is in
 * front of it. Here the load balancer is, and it is the only thing the API
 * will answer.
 */

# ------------------------------------------------------------ load balancer

resource "aws_security_group" "alb" {
  name        = "${local.name}-alb"
  description = "The public load balancer. HTTPS from anywhere, HTTP only to redirect."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${local.name}-alb" }
}

resource "aws_vpc_security_group_ingress_rule" "alb_https" {
  security_group_id = aws_security_group.alb.id
  description       = "HTTPS from the internet: parents, teachers, the apps."
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
  cidr_ipv4         = "0.0.0.0/0"
}

/*
 * Port 80 is open so that somebody typing the address gets a redirect rather
 * than a timeout. The listener on it does nothing else - see
 * load-balancer.tf.
 */
resource "aws_vpc_security_group_ingress_rule" "alb_http" {
  security_group_id = aws_security_group.alb.id
  description       = "HTTP, answered only with a redirect to HTTPS."
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
  cidr_ipv4         = "0.0.0.0/0"
}

/*
 * The load balancer may talk to the API's port and nothing else. AWS gives a
 * new security group an allow-all egress rule; Terraform deletes it when it
 * creates the group, so this rule is the whole of the ALB's outbound.
 */
resource "aws_vpc_security_group_egress_rule" "alb_to_api" {
  security_group_id            = aws_security_group.alb.id
  description                  = "To the API tasks, on the container port only."
  from_port                    = 3000
  to_port                      = 3000
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.api.id
}

# --------------------------------------------------------------------- API

resource "aws_security_group" "api" {
  name        = "${local.name}-api"
  description = "The API tasks, and the migration task. Private subnets, no public address."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${local.name}-api" }
}

resource "aws_vpc_security_group_ingress_rule" "api_from_alb" {
  security_group_id            = aws_security_group.api.id
  description                  = "From the load balancer only."
  from_port                    = 3000
  to_port                      = 3000
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.alb.id
}

/*
 * Outbound to anywhere, through NAT. The same reasoning as dev's: ECR,
 * Secrets Manager, CloudWatch and the payment and SMS providers are all
 * public TLS endpoints, and a prefix-list allowlist mostly produces outages.
 * What changed is that "anywhere" now leaves through one NAT address rather
 * than the task's own, and nothing can come back in on it.
 */
resource "aws_vpc_security_group_egress_rule" "api_all" {
  security_group_id = aws_security_group.api.id
  description       = "ECR, Secrets Manager, CloudWatch, payment and SMS providers - via NAT."
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

# ---------------------------------------------------------------- database

resource "aws_security_group" "db" {
  name        = "${local.name}-db"
  description = "Postgres. Reachable from the API security group and from nothing else."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${local.name}-db" }
}

/*
 * The rule that matters most in this account, and it is dev's rule
 * unchanged: Postgres from the API's security group, from no CIDR at all.
 *
 * No egress rule. RDS answers connections; it does not open them, and its
 * subnets have no route out regardless.
 */
resource "aws_vpc_security_group_ingress_rule" "db_from_api" {
  security_group_id            = aws_security_group.db.id
  description                  = "Postgres from the API and migration tasks only."
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.api.id
}
