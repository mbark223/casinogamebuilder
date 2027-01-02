#!/bin/bash
# Turns on paid fal clips on the hosted library, behind a second password. Safe to run again.
#   bash paid-clips.sh <project-id> < file-holding-only-the-fal-key
set -euo pipefail
PROJECT=${1:?Usage: bash paid-clips.sh <project-id> < key-file}
g() { gcloud --project "$PROJECT" --quiet "$@"; }
SA=serviceAccount:kit-library@$PROJECT.iam.gserviceaccount.com
have() { g "$@" >/dev/null 2>&1; }
for s in kit-fal-key kit-paid-password; do
  have secrets describe $s || g secrets create $s --replication-policy automatic
  g secrets add-iam-policy-binding $s --member "$SA" --role roles/secretmanager.secretAccessor >/dev/null
done
tr -d '\r\n' | g secrets versions add kit-fal-key --data-file=-
have secrets versions access latest --secret kit-paid-password || openssl rand -base64 18 | tr -d '\n' | g secrets versions add kit-paid-password --data-file=-
echo "Restart the app on the server: sudo systemctl restart kit-library"
echo "The password for paid clips is at https://console.cloud.google.com/security/secret-manager/secret/kit-paid-password/versions?project=$PROJECT"
