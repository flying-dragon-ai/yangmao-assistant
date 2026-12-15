#!/usr/bin/env bash
set -euo pipefail
cli="${ECS_CLI:-/d/codingProjects/阿里云ECS/ecs-cli/ecs.sh}"
: "${ECS_SESSION:?Set ECS_SESSION using the CLI handoff}"
ssh_ecs(){ "$cli" ssh -o StrictHostKeyChecking=yes "$@"; }
remote_script="$(dirname "$0")/ecs-switch-remote.sh"
if [[ "$#" == 1 && "$1" == --publish ]]; then
  package=dist/collector.cjs.gz
  digest=$(sha256sum "$package" | cut -d' ' -f1)
  [[ "$digest" =~ ^[a-f0-9]{64}$ ]]
  dest="/opt/yangmao/releases/$digest"
  ssh_ecs "set -eu; install -d -m 700 /opt/yangmao/backups; mkdir -p '$dest'; cd '$dest'; if test -f collector.gz; then cat > /dev/null; printf '%s  collector.gz\n' '$digest' | sha256sum -c -; else tmp=\$(mktemp .incoming-XXXXXXXX); cat > \"\$tmp\"; printf '%s  %s\n' '$digest' \"\$tmp\" | sha256sum -c -; mv -- \"\$tmp\" collector.gz; fi" < "$package"
elif [[ "$#" == 1 && "$1" == --rollback ]]; then
  digest=$(ssh_ecs 'cat /opt/yangmao/previous-release')
elif [[ "$#" == 1 && "$1" =~ ^[a-f0-9]{64}$ ]]; then
  digest="$1"
else
  printf '%s\n' 'Usage: ecs-switch.sh --publish | --rollback | <release-sha256>' >&2
  exit 2
fi
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
ssh_ecs "bash -s -- '$digest'" < "$remote_script"
