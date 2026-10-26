/*
 * The Mux credentials, per docs/adr/0013-lesson-video-on-mux.md.
 *
 * Terraform creates the secret and its shape; it never holds the values. They
 * come from the Mux dashboard and are put into Secrets Manager by hand:
 *
 *   aws secretsmanager put-secret-value --secret-id ai-school-dev/mux \
 *     --secret-string file://mux.json     # never committed
 *
 * The first version is five empty strings, and Terraform ignores every change
 * to it after that. Two reasons for creating one at all. ECS refuses to start
 * a task whose secret has no current version, so a secret with no value would
 * stop the API rather than just the video features. And an empty value is
 * exactly what the API reads as "not configured": the video endpoints answer
 * 503 and everything else carries on.
 */

resource "aws_secretsmanager_secret" "mux" {
  name        = "${local.name}/mux"
  description = "Mux access token, webhook signing secret and URL signing key. Values set by hand."

  # Same seven days as the other dev secrets; see auth-keys.tf.
  recovery_window_in_days = 7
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

  # The real values are written outside Terraform, and a plan must never put
  # the placeholders back over them.
  lifecycle {
    ignore_changes = [secret_string]
  }
}
