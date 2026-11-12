#!/bin/bash
# Checks every Campus OS address from outside the server, over the public
# internet: DNS, TLS and the response. Prints one line per address and exits
# non-zero if any fails. Run after every deploy.
set -uo pipefail

D=lurasoftwaresolutions.com
SITE_SLUG=${SITE_SLUG:-greenwood}
fail=0

check() {
  local url=$1 want=$2 got
  got=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$url")
  if [[ "$got" =~ ^($want)$ ]]; then
    printf 'ok    %s  %s\n' "$got" "$url"
  else
    printf 'FAIL  %s  %s (wanted %s)\n' "$got" "$url" "$want"
    fail=1
  fi
}

check "https://campus-api.$D/healthz" 200
check "https://api.campus-learn.$D/healthz" 200
check "https://campus-erp.$D/" 200
check "https://campus-erp.$D/v1/healthz" '200|404'
check "https://campus-admin.$D/" 200
check "https://campus-os.$D/" 200
check "https://campus-learn.$D/" 200
check "https://campus-seller.$D/" '200|307|308'
check "https://campus-careers.$D/" 200
check "https://campus-market.$D/" 200
check "https://campus-transport.$D/" 302
check "https://$SITE_SLUG.campus-sites.$D/" '200|404'
check "http://campus-erp.$D/" 301

# Certificates: days left on each.
for host in "campus-erp.$D" "$SITE_SLUG.campus-sites.$D"; do
  end=$(echo | openssl s_client -connect "$host:443" -servername "$host" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  if [ -n "$end" ]; then
    printf 'cert  %s expires %s\n' "$host" "$end"
  else
    printf 'FAIL  no certificate for %s\n' "$host"
    fail=1
  fi
done

exit $fail
