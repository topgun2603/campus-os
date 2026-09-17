/*
 * The security groups, which are the boundary here rather than the routing
 * table. See the note in network.tf about why.
 */

resource "aws_security_group" "api" {
  name        = "${local.name}-api"
  description = "The API task. Public IP, because there is no NAT Gateway in the development shape."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${local.name}-api" }
}

/*
 * Outbound only, and to anywhere.
 *
 * The task pulls its image from ECR, reads its password from Secrets Manager
 * and writes logs to CloudWatch, all of which are public endpoints reached
 * over TLS. Narrowing this to prefix lists is possible and is the sort of
 * thing that looks like security and mostly produces outages during a
 * deployment at eight in the morning.
 *
 * There is deliberately no inbound rule. Nothing reaches this task from
 * outside until something is put in front of it, which is S1-INF-06.
 */
resource "aws_vpc_security_group_egress_rule" "api_all" {
  security_group_id = aws_security_group.api.id
  description       = "ECR, Secrets Manager, CloudWatch - all public TLS endpoints."
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_security_group" "db" {
  name        = "${local.name}-db"
  description = "Postgres. Reachable from the API task and from nothing else."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${local.name}-db" }
}

/*
 * The one rule that matters in this file.
 *
 * Postgres accepts connections from the API's security group and from no CIDR
 * at all - not from the VPC range, not from an office address, not from
 * 0.0.0.0/0 "just while we debug". A source security group is a membership
 * rather than an address, so it keeps holding when subnets change and cannot
 * be widened by accident the way a CIDR can.
 *
 * Connecting from a laptop is done through a bastion or a port forward, which
 * is deliberately more effort than editing this line. The database of a school
 * is the thing in this account worth protecting.
 */
resource "aws_vpc_security_group_ingress_rule" "db_from_api" {
  security_group_id            = aws_security_group.db.id
  description                  = "Postgres from the API task only."
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.api.id
}
