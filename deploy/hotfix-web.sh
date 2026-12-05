#!/usr/bin/env bash
# Ship a frontend-only change without re-uploading the whole image:
# copies dist/web to the server and builds a thin layer on top of the running image.
#   usage: deploy/hotfix-web.sh user@host [/opt/sofreh]
set -euo pipefail
HOST="${1:?usage: deploy/hotfix-web.sh user@host [remote_dir]}"
DIR="${2:-/opt/sofreh}"

npm run build:web
ssh "$HOST" "mkdir -p '$DIR/web-hotfix/web'"
rsync -az --delete --partial dist/web/ "$HOST:$DIR/web-hotfix/web/"
ssh "$HOST" "set -e; cd '$DIR'
  printf 'FROM sofreh-app:latest\nCOPY web /app/dist/web\n' > web-hotfix/Dockerfile
  docker tag sofreh-app:latest sofreh-app:prev
  docker build -q -t sofreh-app:latest web-hotfix
  docker compose up -d app
  for i in \$(seq 1 30); do
    s=\$(docker inspect -f '{{.State.Health.Status}}' \$(docker compose ps -q app) 2>/dev/null || true)
    [ \"\$s\" = healthy ] && echo 'app healthy' && exit 0
    sleep 2
  done
  echo 'app not healthy: rolling back'; docker tag sofreh-app:prev sofreh-app:latest; docker compose up -d app; exit 1"
