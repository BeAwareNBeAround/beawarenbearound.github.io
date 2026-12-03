#!/usr/bin/env bash
# Helper script to bootstrap a Google Cloud project for Be Aware Diary Google Drive Sync
# (drive.appdata) and wire VITE_GOOGLE_CLIENT_ID into .env.local or GitHub Actions variables.
#
# Why a helper instead of full automation?
# Google Cloud does not expose a gcloud CLI command or public REST API to create
# standard external Web Application OAuth 2.0 Client IDs. This script automates
# project creation + Drive API enablement, prints direct Console deep-links with the
# exact origins and scope to copy-paste, and saves the resulting Client ID for you.
set -euo pipefail

ENV_TYPE="dev"
PROJECT_ID=""
ORIGINS=""
GH_REPO=""
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: ./scripts/setup-google-oauth.sh [options]

Options:
  --env <dev|prod>        Target environment (default: dev).
                          - prod: https://care.epilepsy.org.hk (separate GCP project!)
                          - dev:  localhost + staging/preview origins on one shared client
  --project-id <id>       GCP project ID to create or reuse (e.g. beaware-diary-dev)
  --origins <csv>         Comma-separated Authorized JavaScript Origins (host only, no path)
  --gh-repo <owner/repo>  Optional GitHub repo to update VITE_GOOGLE_CLIENT_ID via `gh variable set`
  --dry-run               Print commands and Console links without executing gcloud/gh or writing files
  -h, --help              Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env)
      ENV_TYPE="${2:-}"
      shift 2
      ;;
    --project-id)
      PROJECT_ID="${2:-}"
      shift 2
      ;;
    --origins)
      ORIGINS="${2:-}"
      shift 2
      ;;
    --gh-repo)
      GH_REPO="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ "$ENV_TYPE" != "dev" && "$ENV_TYPE" != "prod" ]]; then
  echo "Error: --env must be 'dev' or 'prod' (got '$ENV_TYPE')." >&2
  exit 1
fi

if [[ -z "$PROJECT_ID" ]]; then
  if [[ "$ENV_TYPE" == "prod" ]]; then
    PROJECT_ID="beaware-diary-prod"
  else
    PROJECT_ID="beaware-diary-dev"
  fi
fi

if [[ -z "$ORIGINS" ]]; then
  if [[ "$ENV_TYPE" == "prod" ]]; then
    ORIGINS="https://care.epilepsy.org.hk"
  else
    ORIGINS="http://localhost:5173,http://localhost:4173,https://preview.yookoala.dev,https://yookoala.github.io,https://beawarenbearound.github.io"
  fi
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEBAPP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_LOCAL_FILE="$WEBAPP_DIR/.env.local"
SCOPE="https://www.googleapis.com/auth/drive.appdata"

run_cmd() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

echo "=== Be Aware Diary Google OAuth Setup ($ENV_TYPE) ==="
echo "GCP Project ID : $PROJECT_ID"
echo "Drive Scope    : $SCOPE"
echo "Origins        : $ORIGINS"
echo

if [[ "$DRY_RUN" -eq 0 ]]; then
  if ! command -v gcloud >/dev/null 2>&1; then
    echo "Error: gcloud CLI is not installed. Install Google Cloud SDK first or create the project manually." >&2
    exit 1
  fi
fi

echo "1) Creating / selecting GCP project and enabling Google Drive API..."
if [[ "$DRY_RUN" -eq 1 ]]; then
  run_cmd gcloud projects create "$PROJECT_ID" --name="Be Aware Diary ($ENV_TYPE)"
  run_cmd gcloud services enable drive.googleapis.com --project="$PROJECT_ID"
else
  if ! gcloud projects describe "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud projects create "$PROJECT_ID" --name="Be Aware Diary ($ENV_TYPE)"
  else
    echo "   Project '$PROJECT_ID' already exists — reusing it."
  fi
  gcloud services enable drive.googleapis.com --project="$PROJECT_ID"
fi

echo
echo "2) Complete the 2 Google Cloud Console steps (Google has no CLI API for external Web OAuth clients):"
echo
echo "   Step A — OAuth Consent Screen:"
echo "   https://console.cloud.google.com/apis/credentials/consent?project=${PROJECT_ID}"
echo "     - User Type: External"
echo "     - Scopes: add non-sensitive scope -> ${SCOPE}"
if [[ "$ENV_TYPE" == "prod" ]]; then
  echo "     - Authorized domain: epilepsy.org.hk (add Privacy Policy URL & submit Brand Verification)"
else
  echo "     - Keep Publishing Status as 'Testing' and add your Google test account(s) under Test Users"
fi
echo
echo "   Step B — Create OAuth 2.0 Web Application Client ID:"
echo "   https://console.cloud.google.com/apis/credentials/oauthclient?project=${PROJECT_ID}"
echo "     - Application type: Web application"
echo "     - Authorized JavaScript origins (add each line — host only, no path):"
IFS=',' read -r -a ORIGIN_ARRAY <<< "$ORIGINS"
for origin in "${ORIGIN_ARRAY[@]}"; do
  trimmed="${origin#"${origin%%[![:space:]]*}"}"
  trimmed="${trimmed%"${trimmed##*[![:space:]]}"}"
  if [[ -n "$trimmed" ]]; then
    echo "         $trimmed"
  fi
done
echo "     - Authorized redirect URIs: (leave empty — GIS token model uses popup origins only)"
echo

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] Would prompt for Client ID and save VITE_GOOGLE_CLIENT_ID to $ENV_LOCAL_FILE"
  if [[ -n "$GH_REPO" ]]; then
    echo "[dry-run] Would run: gh variable set VITE_GOOGLE_CLIENT_ID --repo $GH_REPO --body <client-id>"
  fi
  exit 0
fi

read -r -p "3) Paste the generated Google OAuth Client ID (or press Enter to skip saving): " CLIENT_ID
if [[ -z "$CLIENT_ID" ]]; then
  echo "Skipped saving VITE_GOOGLE_CLIENT_ID."
  exit 0
fi

if [[ -f "$ENV_LOCAL_FILE" ]] && grep -q '^VITE_GOOGLE_CLIENT_ID=' "$ENV_LOCAL_FILE"; then
  tmp_file="${ENV_LOCAL_FILE}.tmp.$$"
  awk -v val="$CLIENT_ID" 'BEGIN{FS=OFS="="} $1=="VITE_GOOGLE_CLIENT_ID"{$0="VITE_GOOGLE_CLIENT_ID="val} {print}' "$ENV_LOCAL_FILE" > "$tmp_file"
  mv "$tmp_file" "$ENV_LOCAL_FILE"
else
  printf '\nVITE_GOOGLE_CLIENT_ID=%s\n' "$CLIENT_ID" >> "$ENV_LOCAL_FILE"
fi
echo "Saved VITE_GOOGLE_CLIENT_ID to $ENV_LOCAL_FILE"

if [[ -n "$GH_REPO" ]]; then
  if command -v gh >/dev/null 2>&1; then
    gh variable set VITE_GOOGLE_CLIENT_ID --repo "$GH_REPO" --body "$CLIENT_ID"
    echo "Updated GitHub Actions variable VITE_GOOGLE_CLIENT_ID on $GH_REPO"
  else
    echo "Warning: gh CLI not found; set VITE_GOOGLE_CLIENT_ID manually in GitHub repo Settings -> Variables." >&2
  fi
fi
