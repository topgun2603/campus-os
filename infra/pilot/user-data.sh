#!/bin/bash
# First boot of the app server: Docker, nginx, certbot, the AWS CLI, swap.
# Nothing here knows about Campus OS itself; deploy/pilot/ does that over SSH.
# Progress is in /var/log/cloud-init-output.log.
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive

timedatectl set-timezone Asia/Kolkata

apt-get update
apt-get install -y ca-certificates curl gnupg jq unzip nginx certbot python3-certbot-dns-route53 postgresql-client

# Docker from Docker's own repository: Ubuntu's lags, and the Dockerfiles need
# BuildKit features (cache mounts, ADD --chmod).
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
usermod -aG docker ubuntu

# Old build cache is the main thing that fills the disk.
cat > /etc/cron.weekly/docker-prune <<'EOF'
#!/bin/sh
docker builder prune -af --filter until=168h >/dev/null 2>&1
docker image prune -af --filter until=336h >/dev/null 2>&1
EOF
chmod 755 /etc/cron.weekly/docker-prune

curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o /tmp/awscliv2.zip
unzip -q /tmp/awscliv2.zip -d /tmp
/tmp/aws/install
rm -rf /tmp/aws /tmp/awscliv2.zip

# Swap, so a Next.js build running beside the live services cannot OOM them.
fallocate -l 4G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl -w vm.swappiness=10
echo 'vm.swappiness=10' > /etc/sysctl.d/99-swappiness.conf

# Root-only config, and the code checkout the deploy script writes into.
install -d -m 700 /etc/campus-os
install -d -m 755 -o ubuntu -g ubuntu /opt/campus-os
install -d -m 755 /var/www/certbot

# The RDS trust bundle, for containers that do not carry their own copy.
curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o /etc/campus-os/rds-ca.pem
chmod 644 /etc/campus-os/rds-ca.pem

# Unattended security upgrades are on by default on Ubuntu; reboots are not.
# Reboots stay manual so a kernel update never takes the pilot down mid-day.

touch /var/lib/cloud/instance/campus-os-ready
