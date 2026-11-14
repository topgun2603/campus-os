#!/bin/bash
# The server half of a deploy. Run as root from a release directory that
# deploy.sh has unpacked:
#
#   server.sh build <tag>     build every image for this release
#   server.sh release <tag>   migrate, then restart services one at a time
#   server.sh setup           first time only: database roles, nginx, certificates
#
# Builds run while the old release keeps serving. Only `release` touches what
# is live, and it restarts the two API copies one after the other, so the API
# never stops answering.
set -euo pipefail

cd "$(dirname "$0")"
RELEASE=$(cd ../.. && pwd)
COMPOSE=(docker compose -f compose.yaml)

log() { printf '\n== %s\n' "$*"; }

wait_healthy() {
  local service=$1 id status
  id=$("${COMPOSE[@]}" ps -q "$service")
  for _ in $(seq 1 90); do
    status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")
    case "$status" in
      healthy|running) return 0 ;;
      unhealthy|exited|dead) break ;;
    esac
    sleep 2
  done
  echo "$service is $status" >&2
  docker logs --tail 40 "$id" >&2 || true
  return 1
}

build() {
  export TAG=$1
  log "building release $TAG"
  "${COMPOSE[@]}" build --pull
}

release() {
  export TAG=$1
  ./render-env.sh

  log "migrations"
  docker run --rm --env-file /etc/campus-os/migrate.env "campus-os/api:$TAG" node migrate/dist/cli.js bootstrap

  # Seals any Aadhaar still in plain text (S4-API-100, after 0295). As the app
  # role with the app's env (CAMPUS_OS_PII_KEYS among it), through compose so
  # app.env is read as compose writes it. Idempotent: once done, it finds
  # nothing and says so.
  log "aadhaar backfill"
  "${COMPOSE[@]}" run --rm --no-deps api-1 node api/dist/scripts/aadhaar-backfill.js

  log "redis and temporal"
  "${COMPOSE[@]}" up -d --no-deps redis temporal
  wait_healthy redis
  wait_healthy temporal

  for service in api-1 api-2 learn-api; do
    log "$service"
    "${COMPOSE[@]}" up -d --no-deps "$service"
    wait_healthy "$service"
  done

  log "everything else"
  "${COMPOSE[@]}" up -d --no-deps worker solver console www learn vendor careers market sites
  "${COMPOSE[@]}" up -d --remove-orphans

  ln -sfn "$RELEASE" /opt/campus-os/current
  "${COMPOSE[@]}" ps --format 'table {{.Service}}\t{{.Status}}'

  # Keep the last five releases on disk for a quick rollback.
  ls -1dt /opt/campus-os/releases/*/ | tail -n +6 | xargs -r rm -rf
}

setup() {
  ./render-env.sh

  log "Temporal's database role"
  local db host master temporal
  db=$(aws secretsmanager get-secret-value --region ap-south-1 --secret-id campus-os-pilot/database --query SecretString --output text)
  host=$(jq -r .host <<<"$db")
  master=$(jq -r .master_password <<<"$db")
  temporal=$(jq -r .temporal_password <<<"$db")
  # Passwords travel in the environment and on stdin, never on a command line.
  # They are alphanumeric (random_password, special = false), so quoting is safe.
  {
    echo "SELECT 'CREATE ROLE temporal LOGIN CREATEDB' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'temporal') \\gexec"
    echo "ALTER ROLE temporal PASSWORD '$temporal';"
  } | PGPASSWORD=$master PGSSLMODE=verify-full PGSSLROOTCERT=/etc/campus-os/rds-ca.pem \
    psql -h "$host" -U campus_os_root -d campus_os -v ON_ERROR_STOP=1 -q

  # Its two databases, created by the role itself so it owns them (the RDS
  # master is no superuser). compose sets SKIP_DB_CREATE, so auto-setup only
  # applies the schema.
  for name in temporal temporal_visibility; do
    echo "SELECT 'CREATE DATABASE $name' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$name') \\gexec"
  done | PGPASSWORD=$temporal PGSSLMODE=verify-full PGSSLROOTCERT=/etc/campus-os/rds-ca.pem \
    psql -h "$host" -U temporal -d postgres -v ON_ERROR_STOP=1 -q

  log "nginx"
  install -m 644 nginx/campus-os-proxy.conf /etc/nginx/snippets/campus-os-proxy.conf
  install -m 644 nginx/campus-os-http.conf /etc/nginx/sites-available/campus-os-http.conf
  ln -sfn /etc/nginx/sites-available/campus-os-http.conf /etc/nginx/sites-enabled/campus-os-http.conf
  rm -f /etc/nginx/sites-enabled/default
  # Ubuntu sets these in nginx.conf too (with TLS 1.0 and 1.1); campus-os.conf owns them.
  sed -i -E 's/^(\s*)(ssl_protocols|ssl_prefer_server_ciphers)\b/\1# \2/' /etc/nginx/nginx.conf
  nginx -t && systemctl reload nginx

  certificates
}

# Needs the GoDaddy records and the campus-sites delegation in place first.
certificates() {
  log "certificates"
  local email=${CERT_EMAIL:?CERT_EMAIL is where Let\'s Encrypt sends expiry warnings}
  local d=lurasoftwaresolutions.com
  certbot certonly --webroot -w /var/www/certbot --cert-name campus-os \
    --non-interactive --agree-tos -m "$email" --keep-until-expiring --expand \
    -d "campus-os.$d" -d "campus-erp.$d" -d "campus-admin.$d" -d "campus-learn.$d" -d "campus-transport.$d" \
    -d "campus-seller.$d" -d "campus-careers.$d" -d "campus-market.$d" \
    -d "campus-api.$d" -d "api.campus-learn.$d"
  certbot certonly --dns-route53 --cert-name campus-sites \
    --non-interactive --agree-tos -m "$email" --keep-until-expiring \
    -d "*.campus-sites.$d"

  # Renewals reload nginx so it picks the new certificate up.
  install -d /etc/letsencrypt/renewal-hooks/deploy
  printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
  chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx

  install -m 644 nginx/campus-os.conf /etc/nginx/sites-available/campus-os.conf
  ln -sfn /etc/nginx/sites-available/campus-os.conf /etc/nginx/sites-enabled/campus-os.conf
  nginx -t && systemctl reload nginx
}

case "${1:-}" in
  build)        build "${2:?tag}" ;;
  release)      release "${2:?tag}" ;;
  setup)        setup ;;
  certificates) certificates ;;
  *) echo "usage: server.sh build <tag> | release <tag> | setup | certificates" >&2; exit 2 ;;
esac
