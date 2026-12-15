#!/usr/bin/env bash
# First deployment only. Never overwrite an active release.
set -euo pipefail
cli="${ECS_CLI:-/d/codingProjects/阿里云ECS/ecs-cli/ecs.sh}"
: "${ECS_SESSION:?Set ECS_SESSION from the project handoff first}"
package=dist/collector.cjs.gz
test -f "$package"
"$cli" status | python -c 'import json,sys,datetime as dt; d=json.load(sys.stdin); age=(dt.datetime.now(dt.timezone.utc)-dt.datetime.fromisoformat(d["LastHeartbeatTime"].replace("Z","+00:00"))).total_seconds(); print("heartbeat seconds",age);sys.exit(0 if str(d["CloudAssistantStatus"]).lower()=="true" and -10<age<120 else 1)'
digest=$(sha256sum "$package" | cut -d' ' -f1)
path="/opt/yangmao/releases/$digest"
ssh_ecs(){ "$cli" ssh -o StrictHostKeyChecking=yes "$@"; }
ssh_ecs "set -e; test ! -e /opt/yangmao/releases; test ! -e /opt/yangmao/data; test -z \"\$(docker ps -aq --filter name=^/yangmao-collector\$)\"; test -z \"\$(ss -H -ltn 'sport = :17391')\"; docker image inspect yangmao-node:24.21.0 --format '{{.Id}}'; mkdir -p '$path'; install -d -o 1000 -g 1000 -m 700 /opt/yangmao/data"
ssh_ecs "cat > '$path/collector.gz'" < "$package"
ssh_ecs "set -eu
cd '$path'
printf '%s  collector.gz\\n' '$digest' | sha256sum -c -
gzip -dc collector.gz > collector.cjs
chmod 444 collector.cjs
docker run -d --name yangmao-collector --restart unless-stopped --cpus=0.35 --memory=192m --memory-swap=192m --pids-limit=48 --read-only --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=3m --log-opt max-file=2 --user 1000:1000 -e DATA_DIR=/data -e COLLECTOR_CONTAINER=1 -v /opt/yangmao/data:/data -v '$path/collector.cjs:/app/collector.cjs:ro' -p 127.0.0.1:17391:17391 yangmao-node:24.21.0 node --max-old-space-size=100 /app/collector.cjs
sleep 5
curl -fsS --max-time 10 http://127.0.0.1:17391/health
docker ps --format '{{.Names}} {{.Status}}'"
