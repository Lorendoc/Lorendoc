#!/usr/bin/env bash
set -euo pipefail

work=$(mktemp -d)
volume="lorendoc-ci-$$"
app="lorendoc-app-$$"
static="lorendoc-static-$$"
cleanup() {
  if [[ $1 != 0 ]]; then
    docker logs "$app" >&2 || true
    docker logs "$static" >&2 || true
  fi
  docker rm -f "$app" "$static" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  rm -r -- "$work"
}
trap 'cleanup $?' EXIT

wait_for_http() {
  curl -fsS --retry 20 --retry-all-errors --retry-delay 1 \
    --max-time 5 "$1"
}

start_app() {
  docker run -d --name "$app" -p 127.0.0.1::3000 -v "$volume:/data" lorendoc:ci >/dev/null
  api="http://$(docker port "$app" 3000/tcp)/api/v1"
  wait_for_http "$api/health" >/dev/null
}

start_app
curl -fsS -H 'content-type: application/json' -d '{"title":"Smoke","slug":"smoke"}' "$api/projects" >/dev/null
curl -fsS -H 'content-type: application/json' -d '{"title":"Guide","parentId":null}' "$api/projects/smoke/documents" >/dev/null
docker stop "$app" >/dev/null
docker rm "$app" >/dev/null
start_app
curl -fsS "$api/projects/smoke" >/dev/null
docker exec "$app" node dist/service/build-site.js --data-dir /data --project smoke --output /tmp/website
docker cp "$app:/tmp/website" "$work/site"
docker run -d --name "$static" -p 127.0.0.1::8080 -v "$work/site:/usr/share/nginx/html/docs:ro" lorendoc-static:ci >/dev/null
site="http://$(docker port "$static" 8080/tcp)/docs"
wait_for_http "$site/guide/" > "$work/guide.html"
grep -q '<title>Guide' "$work/guide.html"
curl -fsS "$site/static/viewer.js" >/dev/null
curl -fsS "$site/static/search.json" >/dev/null
curl -fsS "$site/static/mermaid.min.js" >/dev/null
test "$(curl -s -o /dev/null -w '%{http_code}' "$site/missing/")" = 404

