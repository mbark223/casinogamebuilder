#!/bin/bash
# Creates the hosted library in one Google Cloud project. Run it in Cloud Shell:
#   bash setup.sh <project-id> [web address you own]
# Safe to run again: it skips what exists.
set -euo pipefail
PROJECT=${1:?Usage: bash setup.sh <project-id> [domain]}
DOMAIN=${2:-}
REGION=us-east4 ZONE=us-east4-a
HERE=$(cd "$(dirname "$0")" && pwd)
g() { gcloud --project "$PROJECT" --quiet "$@"; }
have() { g "$@" >/dev/null 2>&1; }

echo "Turning on the services it needs..."
g services enable compute.googleapis.com secretmanager.googleapis.com iap.googleapis.com

if ! have secrets versions access latest --secret kit-team-password; then
  have secrets describe kit-team-password || g secrets create kit-team-password --replication-policy automatic
  openssl rand -base64 18 | tr -d '\n' | g secrets versions add kit-team-password --data-file=-
fi

SA=kit-library@$PROJECT.iam.gserviceaccount.com
have iam service-accounts describe "$SA" || { g iam service-accounts create kit-library --display-name "Kit library server"; sleep 10; }
g secrets add-iam-policy-binding kit-team-password --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor >/dev/null

have compute networks describe kits || g compute networks create kits --subnet-mode custom
have compute networks subnets describe kits --region $REGION || g compute networks subnets create kits --network kits --region $REGION --range 10.10.0.0/24
have compute firewall-rules describe kits-web || g compute firewall-rules create kits-web --network kits --allow tcp:80,tcp:443 --source-ranges 0.0.0.0/0
# Sign-in to the server itself only through Google's own gateway.
have compute firewall-rules describe kits-admin || g compute firewall-rules create kits-admin --network kits --allow tcp:22 --source-ranges 35.235.240.0/20

have compute addresses describe kits --region $REGION || g compute addresses create kits --region $REGION
IP=$(g compute addresses describe kits --region $REGION --format 'value(address)')
DOMAIN=${DOMAIN:-${IP//./-}.sslip.io}

if ! have compute resource-policies describe kits-weekly --region $REGION; then
  g compute resource-policies create snapshot-schedule kits-weekly --region $REGION --weekly-schedule sunday --start-time 06:00 --max-retention-days 14
fi
if ! have compute disks describe kits --zone $ZONE; then
  g compute disks create kits --zone $ZONE --size 100GB --type pd-balanced
  g compute disks add-resource-policies kits --zone $ZONE --resource-policies kits-weekly
fi
if ! have compute instances describe kit-library --zone $ZONE; then
  g compute instances create kit-library --zone $ZONE --machine-type e2-medium \
    --image-family debian-12 --image-project debian-cloud --boot-disk-size 20GB --boot-disk-type pd-balanced \
    --network kits --subnet kits --address "$IP" --service-account "$SA" --scopes cloud-platform \
    --disk name=kits,device-name=kits,auto-delete=no --metadata "kit-domain=$DOMAIN" \
    --metadata-from-file "startup-script=$HERE/server.sh" --shielded-secure-boot
fi
echo "The team password is at https://console.cloud.google.com/security/secret-manager/secret/kit-team-password/versions?project=$PROJECT"
echo "Done. The first start takes about 5 to 10 minutes. Then open https://$DOMAIN"
[ -z "${2:-}" ] || echo "Point $DOMAIN at $IP first."
