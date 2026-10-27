/*
 * Where a school's files go: report card PDFs, certificates, the images an
 * OCR pipeline will read in slice four.
 *
 * Free to 5 GB in the first twelve months. Reached through the gateway
 * endpoint in network.tf, so the traffic never leaves AWS and never counts as
 * data transfer.
 */

resource "aws_s3_bucket" "uploads" {
  bucket = "${local.name}-uploads-${data.aws_caller_identity.current.account_id}"

  /*
   * Destroyable, like everything else here. force_destroy lets terraform
   * destroy remove a bucket that still has objects in it, which is right for
   * an account meant to be torn down and would be alarming in production.
   */
  force_destroy = true

  tags = { Name = "${local.name}-uploads" }
}

data "aws_caller_identity" "current" {}

/*
 * Shut before it is ever open.
 *
 * This is the setting behind most of the public-bucket stories, and the reason
 * it is four booleans rather than one is that AWS added them at different
 * times. All four, always: a bucket holding children's records has no version
 * of "public" that is acceptable, including "temporarily, to test something".
 */
resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

/*
 * Versioning, which is here as a recovery story rather than a feature.
 *
 * A file overwritten by a bug, or deleted by somebody sure it was the wrong
 * one, is recoverable. Without this it is not, and "restore from backup" has
 * no meaning for object storage.
 */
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

/*
 * Old versions do not accumulate forever.
 *
 * Versioning without expiry is a bucket that only grows, and the bill arrives
 * eighteen months later looking inexplicable. Ninety days is long enough to
 * recover from any mistake anybody notices.
 */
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

  # S3-OPS-04: the API deletes an unsent chat upload after 7 days. The bucket is
  # versioned, so that leaves a delete marker; this clears markers once no
  # older version remains. (The retention itself is the API's, not S3's: S3
  # cannot know which uploads were ever attached to a message.) Not applied.
  rule {
    id     = "clear-delete-markers"
    status = "Enabled"

    filter {}

    expiration {
      expired_object_delete_marker = true
    }
  }

  depends_on = [aws_s3_bucket_versioning.uploads]
}
