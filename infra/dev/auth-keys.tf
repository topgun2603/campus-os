/*
 * The token signing keys, which the task definition did not have.
 *
 * Found by building the image and running it: the container exits immediately
 * with "Refusing to start: AUTH_JWT_PRIVATE_KEY, AUTH_JWT_PUBLIC_KEY not
 * set". That check is in main.ts on purpose and it is right - unset in
 * production, the API generates an ephemeral pair at boot, so each replica
 * issues tokens the others reject and every deployment signs out every user.
 *
 * Nobody had noticed because api_desired_count is 0, so no task has ever
 * tried to start. A task definition that cannot produce a running task looks
 * exactly like one that can, from the console and from a plan.
 *
 * Ed25519 rather than RSA: the API verifies with jose and EdDSA, the keys are
 * 32 bytes, and there is no parameter to get wrong.
 */

resource "tls_private_key" "jwt" {
  algorithm = "ED25519"
}

resource "aws_secretsmanager_secret" "jwt" {
  name        = "${local.name}/jwt"
  description = "Ed25519 keypair the API signs and verifies access tokens with."

  # Same seven days as the database secret, and for the same reason: a name
  # cannot be reused during the recovery window, so the default of thirty
  # makes destroy-then-apply fail for a month.
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "jwt" {
  secret_id = aws_secretsmanager_secret.jwt.id

  /*
   * Both halves in one secret, injected as two environment variables.
   *
   * The public key is not a secret and could sit in `environment`. Keeping
   * the pair together is worth more than that distinction: they are only
   * valid as a pair, and two sources of truth for one keypair is how a
   * rotation ends up with a private key from today and a public key from last
   * month, which fails as "invalid signature" and not as "mismatched keys".
   *
   * PKCS8 for the private half and SPKI for the public, which is what
   * `pnpm auth:keygen` emits and what jose reads.
   */
  secret_string = jsonencode({
    private = tls_private_key.jwt.private_key_pem_pkcs8
    public  = tls_private_key.jwt.public_key_pem
  })
}

/*
 * Rotating these signs everybody out.
 *
 * Terraform will replace the key on any change to the resource, and the first
 * thing that happens is every access token in every browser and every phone
 * stops verifying. That is the correct behaviour for a compromised key and a
 * bad Tuesday morning otherwise, so it is written here rather than learned.
 */
