/*
 * The app's own keys, generated here so they survive losing the server.
 *
 * TWO_FACTOR_KEY above all: it encrypts every operator's authenticator secret,
 * and a new one locks every operator out. KYC_SEAL_KEY likewise seals every
 * creator's PAN and bank account (0275); a new one makes them unreadable. JWT keys and the playback secret are
 * kept for the same reason in a smaller way - losing them signs everyone out
 * and breaks links already handed out.
 */

resource "tls_private_key" "jwt" {
  algorithm = "ED25519"
}

resource "random_password" "two_factor" {
  length  = 64
  special = false
}

resource "random_password" "kyc_seal" {
  length  = 64
  special = false
}

/*
 * CAMPUS_OS_PII_KEYS (S4-API-100): seals every pupil's Aadhaar. 32 random
 * bytes, base64, named v1. Losing it makes every sealed number unreadable for
 * good, which is why it lives here and not on the server.
 *
 * To rotate: add random_bytes "pii_v2" beside this one, set the value to
 * "v2:<v2>,v1:<v1>" (the first key encrypts, every key decrypts), apply and
 * deploy. Drop v1 only once nothing is sealed under it (docs/deployment.md).
 */
resource "random_bytes" "pii_v1" {
  length = 32
}

resource "random_password" "playback" {
  length  = 64
  special = false
}

resource "random_password" "ai_service" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "app" {
  name                    = "${local.name}/app"
  description             = "Campus OS pilot: keys the app generates for itself"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id

  secret_string = jsonencode({
    AUTH_JWT_PRIVATE_KEY = tls_private_key.jwt.private_key_pem_pkcs8
    AUTH_JWT_PUBLIC_KEY  = tls_private_key.jwt.public_key_pem
    TWO_FACTOR_KEY       = random_password.two_factor.result
    KYC_SEAL_KEY         = random_password.kyc_seal.result
    CAMPUS_OS_PII_KEYS   = "v1:${random_bytes.pii_v1.base64}"
    LMS_PLAYBACK_SECRET  = random_password.playback.result
    AI_SERVICE_TOKEN     = random_password.ai_service.result
  })
}

/*
 * Third-party credentials: Mux, Razorpay, Anthropic, FCM.
 *
 * Terraform creates the secret and never its value, so nothing it does can
 * overwrite what the owner types in. The owner stores the value in the console
 * (Secrets Manager, this secret, "Retrieve secret value", "Edit", Plaintext) as
 * one JSON object; docs/deployment.md lists the keys. Until then the server
 * reads it as empty and those integrations stay off.
 */
resource "aws_secretsmanager_secret" "external" {
  name                    = "${local.name}/external"
  description             = "Campus OS pilot: third-party credentials, entered by hand in the console"
  recovery_window_in_days = 7
}
