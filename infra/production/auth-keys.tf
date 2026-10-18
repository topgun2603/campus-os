/*
 * The access-token signing keys, as in infra/dev/auth-keys.tf, which explains
 * why they exist and why Ed25519.
 *
 * A different keypair from development's, generated in this account. A token
 * signed in dev must not verify here, and with separate keys it cannot.
 *
 * Replacing this resource signs every user out. That is correct for a
 * compromised key and a bad morning otherwise; plan output that shows
 * tls_private_key.jwt being replaced deserves a second look.
 */

resource "tls_private_key" "jwt" {
  algorithm = "ED25519"
}

resource "aws_secretsmanager_secret" "jwt" {
  name        = "${local.name}/jwt"
  description = "Ed25519 keypair the API signs and verifies access tokens with."

  # Thirty days, not dev's seven. See the database secret.
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "jwt" {
  secret_id = aws_secretsmanager_secret.jwt.id

  secret_string = jsonencode({
    private = tls_private_key.jwt.private_key_pem_pkcs8
    public  = tls_private_key.jwt.public_key_pem
  })
}
