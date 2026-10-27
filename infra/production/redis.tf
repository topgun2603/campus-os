/*
 * Redis for the chat socket's adapter (S3-OPS-05).
 *
 * Chat events are pushed to a handset by whichever API task holds its
 * connection. With one task that needs nothing; with the two this root runs,
 * a message sent through task A would reach only the handsets on task A. The
 * Socket.IO Redis adapter carries each event to every task, and this is the
 * Redis it talks to.
 *
 * What it is not: a store. Nothing here is the only copy of anything. A
 * message is committed in Postgres before it is pushed, a handset that missed
 * a push catches up over REST on reconnect, and the adapter is pub/sub, which
 * keeps nothing. So: no snapshots, no persistence, and losing the whole
 * cluster costs a few seconds of live delivery, never a message.
 *
 * Why a replica anyway: without one, replacing the node (a patch, a failure)
 * drops every task's subscription at once. A replica in the other zone makes
 * that a failover. Set redis_node_count to 1 to halve the cost and accept it.
 *
 * Cost: cache.t4g.micro is about $12 a month a node in ap-south-1, so about
 * $24 with the replica and $12 without (owner question D28 estimated $15-25).
 * The root has NOT been applied; nothing here bills until it is.
 */

resource "aws_security_group" "redis" {
  name        = "${local.name}-redis"
  description = "Redis for chat events. Reachable from the API security group and from nothing else."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${local.name}-redis" }
}

# The database rule's twin: by group membership, from no CIDR at all. No
# egress rule: Redis answers connections and opens none.
resource "aws_vpc_security_group_ingress_rule" "redis_from_api" {
  security_group_id            = aws_security_group.redis.id
  description                  = "Redis (TLS) from the API tasks only."
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
  referenced_security_group_id = aws_security_group.api.id
}

# In the private subnets, beside the tasks that use it.
resource "aws_elasticache_subnet_group" "redis" {
  name        = "${local.name}-redis"
  description = "Private subnets for the chat Redis."
  subnet_ids  = [for subnet in aws_subnet.private : subnet.id]
}

# No special characters: the token travels inside a URL, and ElastiCache
# refuses @ " / in one anyway.
resource "random_password" "redis" {
  length  = 48
  special = false
}

resource "aws_elasticache_replication_group" "chat" {
  replication_group_id = "${local.name}-chat"
  description          = "Socket.IO adapter for chat events across API tasks."

  engine         = "redis"
  engine_version = "7.1"
  node_type      = var.redis_node_type
  port           = 6379

  num_cache_clusters         = var.redis_node_count
  automatic_failover_enabled = var.redis_node_count > 1
  multi_az_enabled           = var.redis_node_count > 1

  subnet_group_name  = aws_elasticache_subnet_group.redis.name
  security_group_ids = [aws_security_group.redis.id]

  # Encrypted on the wire, and the token on top of the security group: the
  # group says who may connect, the token says who they are.
  transit_encryption_enabled = true
  at_rest_encryption_enabled = true
  auth_token                 = random_password.redis.result

  # Pub/sub holds nothing worth a snapshot.
  snapshot_retention_limit = 0

  auto_minor_version_upgrade = true
  maintenance_window         = "sun:22:00-sun:23:00"
  apply_immediately          = false

  tags = { Name = "${local.name}-chat" }
}

resource "aws_secretsmanager_secret" "redis" {
  name                    = "${local.name}/redis"
  description             = "Connection string for the chat Redis in ${local.name}."
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "redis" {
  secret_id = aws_secretsmanager_secret.redis.id

  secret_string = jsonencode({
    host       = aws_elasticache_replication_group.chat.primary_endpoint_address
    port       = 6379
    auth_token = random_password.redis.result

    # rediss: TLS. The API reads this as REDIS_URL; unset, it falls back to
    # in-memory delivery on one task.
    url = format(
      "rediss://:%s@%s:%d",
      random_password.redis.result,
      aws_elasticache_replication_group.chat.primary_endpoint_address,
      6379,
    )
  })
}
