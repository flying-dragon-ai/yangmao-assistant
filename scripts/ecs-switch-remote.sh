#!/usr/bin/env bash
# Switch a verified collector release while preserving the public catalogue.
set -euo pipefail
root=/opt/yangmao
active=yangmao-collector
standby=yangmao-collector-switch-standby
image=yangmao-node:24.21.0
digest="$1"
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
exec 9>"$root/switch.lock"
flock -n 9
current=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/collector.cjs"}}{{.Source}}{{end}}{{end}}' "$active")
[[ "$current" =~ ^/opt/yangmao/releases/([a-f0-9]{64})/collector.cjs$ ]]
previous="${BASH_REMATCH[1]}"
next="$root/releases/$digest"
test -f "$next/collector.gz"
(cd "$next"; printf '%s  collector.gz\n' "$digest" | sha256sum -c -)
if [[ "$previous" == "$digest" ]]; then
  curl -fsS --max-time 5 http://127.0.0.1:17391/health
  exit 0
fi
if docker inspect "$standby" >/dev/null 2>&1; then
  printf '%s\n' 'A prior switch left a standby container. Inspect it before retrying.' >&2
  exit 1
fi
test "$(docker inspect --format '{{.State.Running}}' "$active")" = true
test "$(docker port "$active" 17391/tcp)" = '127.0.0.1:17391'
install -d -m 700 "$root/backups"
current_health=$(curl -fsS --max-time 5 http://127.0.0.1:17391/health)
gzip -dc "$next/collector.gz" > "$next/collector.cjs"
chmod 444 "$next/collector.cjs"
docker image inspect "$image" >/dev/null

recover(){
  status=$?
  trap - EXIT HUP INT TERM
  if [[ "$status" == 0 ]]; then return; fi
  if docker inspect "$standby" >/dev/null 2>&1; then
    if docker inspect "$active" >/dev/null 2>&1; then
      docker rm -f "$active" >/dev/null
    fi
    docker rename "$standby" "$active"
  fi
  docker start "$active" >/dev/null
  printf '%s\n' "Restored $previous" >&2
  curl --retry 4 --retry-connrefused --retry-delay 1 -fsS --max-time 4 http://127.0.0.1:17391/health >&2
  exit "$status"
}
trap recover EXIT
trap 'exit 1' HUP INT TERM
docker stop -t 30 "$active" >/dev/null
backup=$(mktemp -d "$root/backups/$(date -u +%Y%m%dT%H%M%S)-XXXXXXXX")
cp -a "$root/data" "$backup/data"
printf '%s\n' "$previous" > "$backup/release"
printf '%s\n' "$current_health" > "$backup/health.json"
docker rename "$active" "$standby"
docker run -d --name "$active" --restart unless-stopped --cpus=0.35 --memory=192m --memory-swap=192m --pids-limit=48 \
  --read-only --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=3m --log-opt max-file=2 \
  --user 1000:1000 -e DATA_DIR=/data -e COLLECTOR_CONTAINER=1 \
  -v "$root/data:/data" -v "$next/collector.cjs:/app/collector.cjs:ro" \
  -p 127.0.0.1:17391:17391 "$image" node --max-old-space-size=100 /app/collector.cjs >/dev/null
next_health=$(curl --retry 5 --retry-connrefused --retry-delay 1 -fsS --max-time 4 http://127.0.0.1:17391/health)
# Ensure the candidate uses the retained catalogue and is healthy before discarding the stopped container.
node_json='const [old,newer]=process.argv.slice(1).map(JSON.parse); if(newer.app!=="yangmao-catalog"||(newer.last??0)<(old.last??0))process.exit(1)'
docker exec "$active" node -e "$node_json" "$current_health" "$next_health"
printf '%s\n' "$previous" > "$root/previous-release"
trap - EXIT HUP INT TERM
docker rm "$standby" >/dev/null
printf 'active=%s previous=%s backup=%s\n%s\n' "$digest" "$previous" "$backup" "$next_health"
