#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="${APP_DIR:-/opt/shipfast}"
cd "$APP_DIR"

: "${NEW_IMAGE_TAG:?NEW_IMAGE_TAG is required}"
: "${DOCKERHUB_USER:?DOCKERHUB_USER is required}"

if [[ ! -f .env ]]; then
  echo "Missing $APP_DIR/.env. Create it with database settings first." >&2
  exit 1
fi

# Remember the currently deployed tag for automatic rollback.
CURRENT_TAG="$(grep '^IMAGE_TAG=' .env | cut -d= -f2- || true)"
if [[ -z "$CURRENT_TAG" ]]; then CURRENT_TAG="latest"; fi

set_tag() {
  local tag="$1"
  if grep -q '^IMAGE_TAG=' .env; then
    sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$tag/" .env
  else
    echo "IMAGE_TAG=$tag" >> .env
  fi
}

export BACKEND_IMAGE="$DOCKERHUB_USER/shipfast-backend"
export FRONTEND_IMAGE="$DOCKERHUB_USER/shipfast-frontend"

echo "Pulling commit-tagged images: $NEW_IMAGE_TAG"
set_tag "$NEW_IMAGE_TAG"
docker compose pull backend frontend
docker compose up -d --no-build --remove-orphans

healthy=0
for attempt in $(seq 1 30); do
  frontend_status="$(docker inspect --format='{{.State.Health.Status}}' shipfast-frontend-1 2>/dev/null || true)"
  backend_status="$(docker inspect --format='{{.State.Health.Status}}' shipfast-backend-1 2>/dev/null || true)"
  if [[ "$frontend_status" == "healthy" && "$backend_status" == "healthy" ]]; then
    healthy=1
    break
  fi
  echo "Waiting for health checks ($attempt/30): frontend=$frontend_status backend=$backend_status"
  sleep 5
done

if [[ "$healthy" == "1" ]]; then
  echo "Deployment healthy: $NEW_IMAGE_TAG"
  exit 0
fi

echo "New release failed health checks. Rolling back to $CURRENT_TAG" >&2
set_tag "$CURRENT_TAG"
docker compose pull backend frontend || true
docker compose up -d --no-build --remove-orphans || true
docker compose ps
docker compose logs --tail=100 backend frontend
exit 1