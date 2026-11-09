/*
 * The app server: Ubuntu 24.04 on ARM, Docker, nginx in front.
 *
 * Every service runs as a container from deploy/pilot/compose.yaml, each bound
 * to 127.0.0.1. nginx on the host terminates TLS and is the only thing on 80
 * and 443. Images are built on this machine from the commit being deployed, so
 * there is no registry and no CI in the path.
 */

data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id"
}

resource "aws_key_pair" "operator" {
  key_name   = "${local.name}-operator"
  public_key = var.ssh_public_key
}

resource "aws_instance" "app" {
  # The AMI is read once. A newer one later must not replace a running server;
  # the OS patches itself (unattended-upgrades) instead.
  ami           = data.aws_ssm_parameter.ubuntu.value
  instance_type = var.instance_type
  subnet_id     = aws_subnet.public[0].id
  key_name      = aws_key_pair.operator.key_name

  vpc_security_group_ids = [aws_security_group.app.id]
  iam_instance_profile   = aws_iam_instance_profile.app.name

  # t4g defaults to unlimited bursting, billed only when used. Builds burst.
  credit_specification {
    cpu_credits = "unlimited"
  }

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2 # containers reach the instance role through docker0
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.root_volume_gb
    encrypted             = true
    delete_on_termination = true
    tags                  = { Name = "${local.name}-app", Backup = "weekly" }
  }

  user_data                   = file("${path.module}/user-data.sh")
  user_data_replace_on_change = false

  disable_api_termination = true

  lifecycle {
    ignore_changes = [ami, user_data]
  }

  tags = { Name = "${local.name}-app" }
}

resource "aws_eip" "app" {
  domain   = "vpc"
  instance = aws_instance.app.id

  tags = { Name = "${local.name}-app" }
}

# ---------------------------------------------------------------------- role

data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "app" {
  name               = "${local.name}-app"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

resource "aws_iam_instance_profile" "app" {
  name = "${local.name}-app"
  role = aws_iam_role.app.name
}

# Session Manager, as a way in that does not depend on the operator's IP.
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "app" {
  statement {
    sid     = "ReadOwnSecrets"
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      aws_secretsmanager_secret.db.arn,
      aws_secretsmanager_secret.app.arn,
      aws_secretsmanager_secret.external.arn,
    ]
  }

  statement {
    sid = "Uploads"
    actions = [
      "s3:GetObject", "s3:PutObject", "s3:DeleteObject",
      "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts",
    ]
    resources = ["${aws_s3_bucket.uploads.arn}/*"]
  }

  statement {
    sid       = "UploadsList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.uploads.arn]
  }

  statement {
    sid       = "ContainerLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"]
    resources = ["${aws_cloudwatch_log_group.app.arn}:*"]
  }

  # certbot's dns-route53 plugin, for the *.campus-sites wildcard certificate.
  statement {
    sid       = "CertificateChallenge"
    actions   = ["route53:ChangeResourceRecordSets", "route53:GetChange"]
    resources = [aws_route53_zone.sites.arn, "arn:aws:route53:::change/*"]
  }

  statement {
    sid       = "CertificateChallengeList"
    actions   = ["route53:ListHostedZones"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "app" {
  name   = "${local.name}-app"
  role   = aws_iam_role.app.id
  policy = data.aws_iam_policy_document.app.json
}

# ------------------------------------------------------------------- backups

resource "aws_iam_role" "dlm" {
  name = "${local.name}-dlm"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "dlm.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

# The server holds nothing that cannot be rebuilt, but a snapshot rebuilds it
# in minutes rather than half an hour.
resource "aws_dlm_lifecycle_policy" "app" {
  description        = "${local.name} app server weekly keep 4"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]
    target_tags    = { Backup = "weekly" }

    schedule {
      name      = "weekly"
      copy_tags = true

      create_rule {
        cron_expression = "cron(0 21 ? * SAT *)" # Sunday 02:30 IST
      }

      retain_rule {
        count = 4
      }
    }
  }
}
