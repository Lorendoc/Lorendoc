#!/usr/bin/env bash
set -euo pipefail

work=$(mktemp -d)
volume="lorendoc-ci-$$"
restore_volume="lorendoc-restored-$$"
app="lorendoc-app-$$"
static="lorendoc-static-$$"
cleanup() {
  if [[ $1 != 0 ]]; then
    docker logs "$app" >&2 || true
    docker logs "$static" >&2 || true
  fi
  docker rm -f "$app" "$static" >/dev/null 2>&1 || true
  docker volume rm "$volume" "$restore_volume" >/dev/null 2>&1 || true
  rm -r -- "$work"
}
trap 'cleanup $?' EXIT

wait_for_http() {
  curl -fsS --retry 20 --retry-all-errors --retry-delay 1 \
    --max-time 5 "$1"
}

start_app() {
  docker run -d --name "$app" -p 127.0.0.1::3000 -v "$2:/data" "$1" >/dev/null
  api="http://$(docker port "$app" 3000/tcp)/api/v1"
  wait_for_http "$api/health" >/dev/null
}

start_app lorendoc:baseline "$volume"
curl -fsS -H 'content-type: application/json' -d '{"title":"Smoke","slug":"smoke"}' "$api/projects" >/dev/null
document=$(curl -fsS -H 'content-type: application/json' -d '{"title":"Guide","parentId":null}' "$api/projects/smoke/documents")
document_id=$(jq -er .id <<< "$document")
revision=$(jq -er .revision <<< "$document")
markdown=$'# Guide\n\n## Installation\n\nVerify the installation.\n'
jq -n --arg revision "$revision" --arg content "$markdown" '{baseRevision:$revision,content:$content}' |
  curl -fsS -X PUT -H 'content-type: application/json' --data-binary @- "$api/projects/smoke/documents/$document_id" >/dev/null
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' | base64 -d > "$work/brand.png"
asset=$(curl -fsS -F "file=@$work/brand.png" "$api/projects/smoke/assets" | jq -er .asset.id)
curl -fsS -X PUT -H 'content-type: application/json' \
  -d "$(jq -n --arg logo "$asset" '{title:"Release Handbook",logo:$logo}')" "$api/projects/smoke/appearance" >/dev/null

docker stop "$app" >/dev/null
docker rm "$app" >/dev/null
docker run --rm --user 0:0 -v "$volume:/data:ro" --entrypoint tar lorendoc:baseline -C /data -cf - . > "$work/data.tar"
test -s "$work/data.tar"

verify_project() {
  curl -fsS "$api/projects/smoke" | jq -e --arg logo "$asset" '.appearance == {title:"Release Handbook",logo:$logo}' >/dev/null
  curl -fsS "$api/projects/smoke/documents/$document_id" | jq -e --arg content "$markdown" '.content == $content' >/dev/null
  curl -fsS "$api/projects/smoke/assets/$asset/file" > "$work/verified.png"
  cmp "$work/brand.png" "$work/verified.png"
}

start_app lorendoc:ci "$volume"
health=""
for _ in {1..25}; do
  health=$(docker inspect --format '{{.State.Health.Status}}' "$app")
  [[ $health == healthy ]] && break
  sleep 1
done
test "$health" = healthy
verify_project
docker stop "$app" >/dev/null
docker rm "$app" >/dev/null
docker volume create "$restore_volume" >/dev/null
docker run --rm -i --user 0:0 -v "$restore_volume:/data" --entrypoint tar lorendoc:ci -C /data -xf - < "$work/data.tar"
start_app lorendoc:ci "$restore_volume"
verify_project
docker exec "$app" node dist/service/build-site.js --data-dir /data --project smoke --output /tmp/website
docker cp "$app:/tmp/website" "$work/site"
docker run -d --name "$static" -p 127.0.0.1::8080 -v "$work/site:/usr/share/nginx/html/docs:ro" lorendoc-static:ci >/dev/null
site="http://$(docker port "$static" 8080/tcp)/docs"
wait_for_http "$site/guide/" > "$work/guide.html"
grep -q '<title>Guide' "$work/guide.html"
grep -q 'Verify the installation.' "$work/guide.html"
curl -fsS "$site/assets/images/$asset" > "$work/published.png"
cmp "$work/brand.png" "$work/published.png"
curl -fsS "$site/static/viewer.js" >/dev/null
curl -fsS "$site/static/search.json" >/dev/null
curl -fsS "$site/static/mermaid.min.js" >/dev/null
test "$(curl -s -o /dev/null -w '%{http_code}' "$site/missing/")" = 404

