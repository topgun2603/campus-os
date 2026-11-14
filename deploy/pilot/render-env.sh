#!/bin/bash
# Writes the secret env files from Secrets Manager. Runs on the server as root.
#
# The server's own role reads the secrets, so no secret ever passes through an
# operator's terminal or a log. Files are created under umask 077: root-only,
# mode 600. Values are written as JSON strings, which compose's env_file reads
# with \n turned back into newlines (the JWT keys are PEM).
#
#   sudo deploy/pilot/render-env.sh
set -euo pipefail
umask 077

REGION=ap-south-1
PREFIX=campus-os-pilot
OUT=/etc/campus-os

secret() { aws secretsmanager get-secret-value --region "$REGION" --secret-id "$PREFIX/$1" --query SecretString --output text; }

db=$(secret database)
app=$(secret app)
# Empty until the owner stores the third-party credentials in the console.
external=$(secret external 2>/dev/null || echo '{}')
account=$(aws sts get-caller-identity --query Account --output text)

# KEY="value" for each non-empty field, in compose's env_file syntax.
envlines() { jq -r 'to_entries[] | select(.value != "" and .value != null) | "\(.key)=\(.value | tostring | tojson)"'; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
  echo "# Written by render-env.sh. Do not edit; edit the secrets and run it again."
  jq -n --argjson db "$db" '{DATABASE_URL: $db.app_url}' | envlines
  # The app's own keys, CAMPUS_OS_PII_KEYS among them (S4-API-100): the API and
  # the Aadhaar backfill read it here, and nothing else on the server holds it.
  echo "$app" | jq 'del(.AI_SERVICE_TOKEN)' | envlines
  echo "$external" | jq 'del(.ANTHROPIC_API_KEY)' | envlines
  echo "UPLOADS_BUCKET=\"$PREFIX-uploads-$account\""
  # Push only once the service account is in the external secret.
  if [ -n "$(echo "$external" | jq -r '.FCM_SERVICE_ACCOUNT_JSON // empty')" ]; then
    echo 'PUSH_PROVIDER="fcm"'
  fi
} > "$tmp/app.env"

{
  echo "# Written by render-env.sh."
  jq -n --argjson db "$db" '{
      POSTGRES_SEEDS: $db.host,
      POSTGRES_TLS_SERVER_NAME: $db.host,
      SQL_HOST_NAME: $db.host,
      POSTGRES_PWD: $db.temporal_password
    }' | envlines
} > "$tmp/temporal.env"

# Migrations and first-time setup only: the master URL and the role passwords
# bootstrap sets. Never given to a running service. Read by plain `docker run
# --env-file`, which keeps quotes, so these are written bare; none holds a newline.
{
  echo "# Written by render-env.sh. For one-off migrate and setup containers only."
  jq -nr --argjson db "$db" '{
      DATABASE_MIGRATION_URL: $db.migration_url,
      APP_DATABASE_PASSWORD: $db.app_password,
      AI_DATABASE_PASSWORD: $db.ai_password
    } | to_entries[]
      | if (.value | test("\n")) then error("\(.key) holds a newline") else "\(.key)=\(.value)" end'
} > "$tmp/migrate.env"

for f in app temporal migrate; do
  install -m 600 -o root -g root "$tmp/$f.env" "$OUT/$f.env"
done

echo "Wrote $OUT/app.env, temporal.env and migrate.env (mode 600)."
