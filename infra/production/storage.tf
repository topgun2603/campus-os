/*
 * The school's files. Dev's bucket, with the destroyable parts removed and
 * one rule added.
 *
 * Note that the API does not write here yet: services/api/src/storage writes
 * to STORAGE_DIR on local disk, which on Fargate is the task's own ephemeral
 * storage and is gone when the task is replaced. UPLOADS_BUCKET is passed to
 * the task, as in dev, for the change that moves storage onto S3. Until that
 * lands, production must not be offered to a school that uploads files. See
 * the README.
 */

data "aws_caller_identity" "current" {}

resource "aws_s3_bucket" "uploads" {
  bucket = "${local.name}-uploads-${data.aws_caller_identity.current.account_id}"

  # Not force_destroy. A bucket holding a school's records should be
  # impossible to delete while it still has anything in it.
  force_destroy = false

  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = "${local.name}-uploads" }
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    id     = "expire-old-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 90
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.uploads]
}

/*
 * The added rule: no plaintext. Every request that does not arrive over TLS
 * is refused, whoever makes it. The SDK uses HTTPS by default, so this
 * changes nothing for the API - it closes the path for anything that does
 * not.
 */
data "aws_iam_policy_document" "uploads_tls_only" {
  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.uploads.arn,
      "${aws_s3_bucket.uploads.arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  policy = data.aws_iam_policy_document.uploads_tls_only.json

  depends_on = [aws_s3_bucket_public_access_block.uploads]
}
