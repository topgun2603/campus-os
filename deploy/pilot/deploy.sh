#!/bin/bash
# Deploys a commit to the pilot server. Run from the repository on the
# operator's machine (Git Bash on Windows), signed in with `aws sso login
# --profile campus-os`:
#
#   deploy/pilot/deploy.sh            the commit checked out now
#   deploy/pilot/deploy.sh <commit>   any other, e.g. to roll back
#
# Needs CAMPUS_OS_HOST (the Elastic IP) and the SSH key at ~/.ssh/campus_os_pilot.
# No CI is involved: the server builds the images from the commit itself.
set -euo pipefail

REF=${1:-HEAD}
TAG=$(git rev-parse --short=12 "$REF^{commit}")
HOST=${CAMPUS_OS_HOST:?set CAMPUS_OS_HOST to the server IP (terraform output server_ip)}
KEY=${CAMPUS_OS_KEY:-$HOME/.ssh/campus_os_pilot}
export AWS_PROFILE=${AWS_PROFILE:-campus-os} AWS_REGION=ap-south-1
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "ubuntu@$HOST")
DIR=/opt/campus-os/releases/$TAG

if [ "$REF" = HEAD ] && [ -n "$(git status --porcelain)" ]; then
  echo "Uncommitted changes. Commit first: a release is a commit, nothing else." >&2
  exit 1
fi

echo "== copying $TAG"
git archive --format=tar "$TAG" | "${SSH[@]}" "sudo rm -rf $DIR && sudo mkdir -p $DIR && sudo tar -x -C $DIR"

echo "== building on the server (the running release keeps serving)"
"${SSH[@]}" "sudo bash $DIR/deploy/pilot/server.sh build $TAG"

echo "== database snapshot before migrating"
SNAP=campus-os-pilot-pre-$TAG-$(date +%Y%m%d-%H%M)
aws rds create-db-snapshot --db-instance-identifier campus-os-pilot --db-snapshot-identifier "$SNAP" >/dev/null
aws rds wait db-snapshot-available --db-snapshot-identifier "$SNAP"
echo "snapshot $SNAP"

echo "== releasing"
"${SSH[@]}" "sudo bash $DIR/deploy/pilot/server.sh release $TAG"

# Keep the ten newest pre-deploy snapshots; automated backups cover the rest.
aws rds describe-db-snapshots --db-instance-identifier campus-os-pilot --snapshot-type manual \
  --query "reverse(sort_by(DBSnapshots[?starts_with(DBSnapshotIdentifier, 'campus-os-pilot-pre-')], &SnapshotCreateTime))[10:].DBSnapshotIdentifier" \
  --output text | tr '\t' '\n' | grep . | while read -r old; do
    aws rds delete-db-snapshot --db-snapshot-identifier "$old" >/dev/null && echo "deleted old snapshot $old"
  done || true

echo "== checking from outside"
"$(dirname "$0")/check.sh"
