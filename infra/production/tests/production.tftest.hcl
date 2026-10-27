# A plan against mocked providers: no account, no credentials, no cost.
#
# `terraform validate` checks that every attribute exists. It cannot check
# that the conditionals, the for_each maps and the NAT routing produce the
# shape this root promises, because those depend on values. This does, by
# planning with fake providers - so the promises that matter most (the
# database is Multi-AZ, private and undeletable; nothing in the private tier
# has a public address) are asserted on every pull request, not only when
# somebody runs a real plan.
#
#   terraform init -backend=false && terraform test

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = {
      names = ["ap-south-1a", "ap-south-1b", "ap-south-1c"]
    }
  }

  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "111122223333"
    }
  }

  # IAM policy documents render to JSON at plan time in the real provider;
  # the mock would invent a random string, which IAM resources reject.
  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }
}

mock_provider "random" {}
mock_provider "tls" {}

variables {
  aws_account_id = "111122223333"
  alert_email    = "owner@example.in"
  api_domain     = "api.example.in"
  api_image_tag  = "0123456789abcdef0123456789abcdef01234567"
}

run "default_shape" {
  command = plan

  assert {
    condition     = aws_db_instance.main.multi_az && !aws_db_instance.main.publicly_accessible
    error_message = "The database must be Multi-AZ and not publicly accessible."
  }

  assert {
    condition     = aws_db_instance.main.deletion_protection && !aws_db_instance.main.skip_final_snapshot && aws_db_instance.main.storage_encrypted
    error_message = "The database must be encrypted, deletion-protected and leave a final snapshot."
  }

  assert {
    condition     = aws_db_instance.main.engine_version == "16"
    error_message = "db/migrations is written against Postgres 16."
  }

  assert {
    condition     = length(aws_subnet.public) == 2 && length(aws_subnet.private) == 2 && length(aws_subnet.database) == 2
    error_message = "Two zones, three tiers."
  }

  assert {
    condition     = length(aws_nat_gateway.main) == 1
    error_message = "One NAT Gateway by default."
  }

  assert {
    condition     = !aws_ecs_service.api.network_configuration[0].assign_public_ip
    error_message = "API tasks must not have public addresses."
  }

  assert {
    condition     = aws_ecs_service.api.desired_count == 2
    error_message = "Two tasks by default, one per zone."
  }

  assert {
    condition     = alltrue([for s in aws_subnet.public : !s.map_public_ip_on_launch])
    error_message = "Nothing launched into a public subnet should get an address by accident."
  }

  # Values that are ids of other resources are unknown in a plan, so the
  # assertion is the negative one: no address range of any kind.
  assert {
    condition     = aws_vpc_security_group_ingress_rule.db_from_api.cidr_ipv4 == null && aws_vpc_security_group_ingress_rule.db_from_api.cidr_ipv6 == null && aws_vpc_security_group_ingress_rule.db_from_api.prefix_list_id == null
    error_message = "Postgres is reachable from the API security group, never from a CIDR."
  }

  assert {
    condition     = aws_ecr_repository.api.image_tag_mutability == "IMMUTABLE"
    error_message = "Production image tags are immutable."
  }

  # The repository moved once (S1-INF-11) and the old name stayed here, so
  # GitHub's token for the new one could never assume the role. Pinned, so
  # the next move fails a test instead of a deploy.
  assert {
    condition = contains(flatten([
      for c in data.aws_iam_policy_document.github_assume.statement[0].condition :
      c.values if c.variable == "token.actions.githubusercontent.com:sub"
    ]), "repo:SRI-REAL-TIME/ai-school-saas:environment:production")
    error_message = "The CI role must trust the production environment of SRI-REAL-TIME/ai-school-saas."
  }

  assert {
    condition     = length(aws_route53_record.acm_validation) == 0 && length(aws_route53_record.api) == 0
    error_message = "Without a hosted zone, no Route 53 records are written."
  }

  assert {
    condition     = output.monthly_cost_note == "About $149/month: NAT $41 (1 gateway(s)), public IPv4 $11, load balancer ~$20, RDS db.t3.micro Multi-AZ $26 + storage ~$6, Fargate ~$18 (2 task(s)), Redis ~$24 (2 node(s)), other ~$3."
    error_message = "The cost note changed: ${output.monthly_cost_note}"
  }
}

run "redis_is_private_encrypted_and_api_only" {
  command = plan

  assert {
    condition     = aws_elasticache_replication_group.chat.transit_encryption_enabled && aws_elasticache_replication_group.chat.at_rest_encryption_enabled
    error_message = "The chat Redis must be encrypted in transit and at rest."
  }

  assert {
    condition     = aws_elasticache_replication_group.chat.automatic_failover_enabled && aws_elasticache_replication_group.chat.num_cache_clusters == 2
    error_message = "By default the chat Redis is a primary and a replica with failover."
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.redis_from_api.from_port == 6379 && aws_vpc_security_group_ingress_rule.redis_from_api.cidr_ipv4 == null
    error_message = "Redis admits the API security group on 6379 and no CIDR."
  }
}

run "nat_per_zone_and_route53" {
  command = plan

  variables {
    nat_gateway_per_az = true
    route53_zone_id    = "Z0123456789ABCDEFGHIJ"
  }

  assert {
    condition     = length(aws_nat_gateway.main) == 2
    error_message = "One NAT Gateway per zone."
  }

  assert {
    condition     = length(aws_route53_record.acm_validation) == 1 && length(aws_route53_record.api) == 1
    error_message = "With a hosted zone, the validation and alias records are written."
  }
}

run "refuses_the_development_account" {
  command = plan

  variables {
    aws_account_id = "415400464575"
  }

  expect_failures = [var.aws_account_id]
}

run "refuses_another_region" {
  command = plan

  variables {
    region = "us-east-1"
  }

  expect_failures = [var.region]
}

run "refuses_latest" {
  command = plan

  variables {
    api_image_tag = "latest"
  }

  expect_failures = [var.api_image_tag]
}
