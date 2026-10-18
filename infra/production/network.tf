/*
 * The network: three tiers, and only the first one has a route in.
 *
 *   public    the load balancer and the NAT Gateway. Routes to the internet
 *             gateway. Nothing of ours with data on it lives here.
 *   private   the API tasks and the migration task. No public addresses;
 *             outbound only, through NAT.
 *   database  RDS. No route out at all - not even through NAT. A database
 *             has no reason to start a connection to anything.
 *
 * This is what infra/dev gave up for cost and said so: there, a task sits in
 * a public subnet and the security group is the only boundary. Here a
 * misconfigured security group on the API still leaves it in a subnet with
 * no route from the internet, and one on the database leaves it in a subnet
 * with no route anywhere.
 */

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  name = "${var.project}-${var.environment}"

  azs = slice(data.aws_availability_zones.available.names, 0, var.az_count)

  /*
   * Where the NAT Gateways go: every zone, or only the first. Each private
   * route table then points at the gateway in its own zone if there is one,
   * and at the first zone's otherwise.
   */
  nat_azs = var.nat_gateway_per_az ? local.azs : [local.azs[0]]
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

/*
 * /24s carved from the /16 with gaps between the tiers: public from .0,
 * private from .10, database from .20. The gaps cost nothing and mean a
 * third zone, or a fourth tier, slots in without renumbering anything.
 */
resource "aws_subnet" "public" {
  for_each = { for i, az in local.azs : az => i }

  vpc_id            = aws_vpc.main.id
  availability_zone = each.key
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, each.value)

  # The load balancer gets its addresses from AWS, not from this flag, and
  # nothing else should be launched here. So: off.
  map_public_ip_on_launch = false

  tags = { Name = "${local.name}-public-${each.key}", Tier = "public" }
}

resource "aws_subnet" "private" {
  for_each = { for i, az in local.azs : az => i }

  vpc_id            = aws_vpc.main.id
  availability_zone = each.key
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, 10 + each.value)

  tags = { Name = "${local.name}-private-${each.key}", Tier = "private" }
}

resource "aws_subnet" "database" {
  for_each = { for i, az in local.azs : az => i }

  vpc_id            = aws_vpc.main.id
  availability_zone = each.key
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, 20 + each.value)

  tags = { Name = "${local.name}-database-${each.key}", Tier = "database" }
}

# ------------------------------------------------------------------ public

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

# --------------------------------------------------------------------- NAT

/*
 * About $41 a month each, plus $0.056 per GB that passes through, before a
 * single request. See nat_gateway_per_az in variables.tf for one against
 * two.
 *
 * What goes through it: the image pull from ECR (its layers come from S3,
 * which the gateway endpoint below takes off this path), Secrets Manager at
 * task launch, CloudWatch Logs, and whatever the API calls outbound -
 * Razorpay, SMS. Interface endpoints for ECR, Logs and Secrets Manager would
 * take those off NAT too, and would cost about $8 a month per service per
 * zone - more than the NAT data they save at this traffic.
 */
resource "aws_eip" "nat" {
  for_each = toset(local.nat_azs)

  domain = "vpc"

  tags = { Name = "${local.name}-nat-${each.key}" }
}

resource "aws_nat_gateway" "main" {
  for_each = toset(local.nat_azs)

  allocation_id = aws_eip.nat[each.key].id
  subnet_id     = aws_subnet.public[each.key].id

  tags = { Name = "${local.name}-${each.key}" }

  depends_on = [aws_internet_gateway.main]
}

# ----------------------------------------------------------------- private

resource "aws_route_table" "private" {
  for_each = aws_subnet.private

  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    nat_gateway_id = (
      contains(local.nat_azs, each.key)
      ? aws_nat_gateway.main[each.key].id
      : aws_nat_gateway.main[local.nat_azs[0]].id
    )
  }

  tags = { Name = "${local.name}-private-${each.key}" }
}

resource "aws_route_table_association" "private" {
  for_each = aws_subnet.private

  subnet_id      = each.value.id
  route_table_id = aws_route_table.private[each.key].id
}

# ---------------------------------------------------------------- database

/*
 * A route table with no routes beyond the VPC's own. The database subnets
 * cannot reach the internet and the internet cannot reach them, whatever a
 * security group says.
 */
resource "aws_route_table" "database" {
  vpc_id = aws_vpc.main.id

  tags = { Name = "${local.name}-database" }
}

resource "aws_route_table_association" "database" {
  for_each = aws_subnet.database

  subnet_id      = each.value.id
  route_table_id = aws_route_table.database.id
}

/*
 * The S3 gateway endpoint: free, as in dev, and here it also saves money.
 *
 * ECR serves image layers out of S3, so without this every image pull - two
 * tasks, every deployment - would be NAT data processing at $0.056/GB on a
 * ~450 MB image. With it, the pull's bulk never touches the NAT Gateway.
 * Uploads to the school's bucket take the same path.
 */
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [for rt in aws_route_table.private : rt.id]

  tags = { Name = "${local.name}-s3" }
}
