#!/bin/bash
# Runs as root on the server at every start. The first run installs everything; later runs change nothing.
set -euo pipefail
REPO=https://github.com/mbark223/casinogamebuilder
BRANCH=hosted
NODE=v22.24.0
APP=/opt/kit-library
DATA=/mnt/kits
meta() { curl -sfH 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/$1"; }

# The kits live on their own disk, so the server can be replaced without losing them.
DISK=/dev/disk/by-id/google-kits
blkid "$DISK" >/dev/null || mkfs.ext4 -q "$DISK"
mkdir -p "$DATA"
grep -q " $DATA " /etc/fstab || echo "$DISK $DATA ext4 defaults,nofail 0 2" >> /etc/fstab
mountpoint -q "$DATA" || mount "$DATA"

if [ ! -f /etc/systemd/system/kit-library.service ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get install -yq git caddy xz-utils python3
  cd /tmp
  curl -sSfO "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz"
  curl -sSf "https://nodejs.org/dist/$NODE/SHASUMS256.txt" | grep " node-$NODE-linux-x64.tar.xz\$" | sha256sum -c -
  tar -xJf "node-$NODE-linux-x64.tar.xz" -C /usr/local --strip-components=1
  id kits >/dev/null 2>&1 || useradd --system --create-home kits
  chown kits: "$DATA"
  [ -d "$APP/.git" ] || git clone -q -b "$BRANCH" "$REPO" "$APP"
  chown -R kits: "$APP"

  cat > /usr/local/bin/kit-update <<EOF
#!/bin/bash
# Installs the newest version of the app.
set -euo pipefail
cd $APP
sudo -u kits git pull -q --ff-only
sudo -u kits npm ci --no-audit --no-fund
sudo -u kits npm run build
systemctl restart kit-library
EOF

  # Reads the passwords and the fal key from Secret Manager into memory only.
  cat > /usr/local/bin/kit-password <<'EOF'
#!/bin/bash
set -euo pipefail
md() { curl -sfH 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/$1"; }
TOKEN=$(md instance/service-accounts/default/token | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')
umask 077
secret() { curl -sf -H "Authorization: Bearer $TOKEN" "https://secretmanager.googleapis.com/v1/projects/$(md project/project-id)/secrets/$1/versions/latest:access"; }
secret kit-team-password | python3 -c 'import base64,json,sys; print("TEAM_PASSWORD=" + json.dumps(base64.b64decode(json.load(sys.stdin)["payload"]["data"]).decode().strip()))' > /run/kit-library.env
# Optional: the fal API key, and the second password that paid clips need.
for pair in FAL_KEY:kit-fal-key PAID_PASSWORD:kit-paid-password; do
  if VALUE=$(secret "${pair#*:}"); then
    printf %s "$VALUE" | NAME=${pair%%:*} python3 -c 'import base64,json,os,sys; print(os.environ["NAME"] + "=" + json.dumps(base64.b64decode(json.load(sys.stdin)["payload"]["data"]).decode().strip()))' >> /run/kit-library.env
  fi
done
EOF

  cat > /usr/local/bin/kit-import <<EOF
#!/bin/bash
# kit-import <listing.json> <games.json>: stops the app, loads the kits, starts the app again.
# Keeps going if you disconnect. Follow it with: journalctl -fu kit-import
set -euo pipefail
install -o kits -m 600 "\$1" $DATA/listing.json
install -o kits -m 600 "\$2" $DATA/games.json
systemctl reset-failed kit-import 2>/dev/null || true
systemd-run --unit=kit-import --uid=kits --working-directory=$APP --setenv=DATA_DIR=$DATA/library \
  --property=Conflicts=kit-library.service --property=After=kit-library.service \
  --property="ExecStopPost=+/bin/systemctl start --no-block kit-library" \
  /usr/local/bin/npm run import:share -- --listing $DATA/listing.json --map $DATA/games.json
EOF
  cat > /usr/local/bin/kit-brand <<EOF
#!/bin/bash
# kit-brand <folder with brand.json and its files>
set -euo pipefail
in=\$(mktemp -d); trap 'rm -rf "\$in"' EXIT
cp -r "\$1"/. "\$in"; chown -R kits: "\$in"
cd $APP && runuser -u kits -- env DATA_DIR=$DATA/library /usr/local/bin/npm run import:brand -- "\$in"
EOF
  chmod 755 /usr/local/bin/kit-*

  cat > /etc/systemd/system/kit-library.service <<EOF
[Unit]
Description=Casino kit library
Wants=network-online.target
After=network-online.target
RequiresMountsFor=$DATA
[Service]
User=kits
WorkingDirectory=$APP
Environment=NODE_ENV=production HOSTED=1 DATA_DIR=$DATA/library
EnvironmentFile=-/etc/kit-library.env
EnvironmentFile=-/run/kit-library.env
ExecStartPre=+/usr/local/bin/kit-password
# systemd allows one copy at a time, so a marker left by a crash is always old.
ExecStartPre=/bin/rm -f $DATA/library/in-use
ExecStart=/usr/local/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
[Install]
WantedBy=multi-user.target
EOF
  printf '%s {\n\treverse_proxy 127.0.0.1:3000\n}\n' "$(meta attributes/kit-domain)" > /etc/caddy/Caddyfile
  systemctl daemon-reload
  systemctl enable -q kit-library caddy
  kit-update
  systemctl restart caddy
fi
