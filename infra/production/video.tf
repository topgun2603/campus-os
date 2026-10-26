/*
 * The Mux credentials, per docs/adr/0013-lesson-video-on-mux.md.
 *
 * The same shape as infra/dev/video.tf, and the same rule: Terraform creates
 * the secret, never the values. Production's keys are a separate Mux
 * environment from development's - a webhook signed for one must not verify
 * in the other - and are put in by hand:
 *
 *   aws secretsmanager put-secret-value --secret-id ai-school-production/mux \
 *     --secret-string file://mux.json     # never committed
 *
 * Until they are, the placeholder's empty strings make the video endpoints
 * answer 503 and leave the rest of the API running.
 */

resource "aws_secretsmanager_secret" "mux" {
  name        = "${local.name}/mux"
  description = "Mux access token, webhook signing secret and URL signing key. Values set by hand."

  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "mux" {
  secret_id = aws_secretsmanager_secret.mux.id

  secret_string = jsonencode({
    token_id            = ""
    token_secret        = ""
    webhook_secret      = ""
    signing_key_id      = ""
    signing_key_private = ""
  })

  lifecycle {
    ignore_changes = [secret_string]
  }
}
