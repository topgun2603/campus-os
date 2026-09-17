/*
 * The network, and the one decision in it that is about money.
 *
 * There is no NAT Gateway. A NAT Gateway is about $41 a month in ap-south-1
 * before it carries a byte, and it exists so that things in private subnets
 * can reach the internet outbound. The alternative for a development account
 * is what this does: put the task in a public subnet and let the security
 * group be the boundary rather than the routing table.
 *
 * That is a real reduction in defence in depth and it is worth naming rather
 * than glossing. A misconfigured security group here exposes a task directly;
 * in the production shape it would still be behind a subnet with no route in.
 * S1-INF-06 is where that gets paid for. This account holds no school's data,
 * which is the whole reason the trade is acceptable here and nowhere else.
 */

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  name = "${var.project}-${var.environment}"

  /*
   * Every zone in the region, though only one is used at a time.
   *
   * RDS requires a subnet group spanning at least two availability zones even
   * for a single-AZ instance - it will not create one otherwise. Two was
   * enough to satisfy that rule and was not enough in practice: the first
   * apply failed with InsufficientDBInstanceCapacity, because a burstable
   * instance class is exactly the kind AWS runs out of, and with two zones
   * offered there were only two places it could look.
   *
   * Subnets cost nothing, so there is no reason to be frugal with them. All
   * three also means moving to Multi-AZ later is a flag rather than a
   * migration.
   */
  azs = data.aws_availability_zones.available.names
}

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = local.name }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = { Name = local.name }
}

resource "aws_subnet" "public" {
  for_each = { for i, az in local.azs : az => i }

  vpc_id                  = aws_vpc.main.id
  availability_zone       = each.key
  cidr_block              = cidrsubnet(var.vpc_cidr, 8, each.value)
  map_public_ip_on_launch = true

  tags = { Name = "${local.name}-public-${each.key}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "${local.name}-public" }
}

resource "aws_route_table_association" "public" {
  for_each = aws_subnet.public

  subnet_id      = each.value.id
  route_table_id = aws_route_table.public.id
}

/*
 * The S3 gateway endpoint, which is free, and is the reason the absence of a
 * NAT Gateway does not hurt.
 *
 * Traffic to S3 leaves through this rather than through the internet gateway,
 * which means it never crosses the public internet and never counts as data
 * transfer. An interface endpoint would cost about $7 a month per service; a
 * gateway endpoint costs nothing, and S3 is one of only two services that
 * offer one.
 */
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.public.id]

  tags = { Name = "${local.name}-s3" }
}
