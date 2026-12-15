#!/usr/bin/env bash
set -eu
cli="${ECS_CLI:-/d/codingProjects/阿里云ECS/ecs-cli/ecs.sh}"
options=(-o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -N -L 127.0.0.1:17392:127.0.0.1:17391)
if [[ "$#" == 0 ]]; then
  exec "$cli" ssh "${options[@]}"
fi
if [[ "$#" != 1 || "$1" != --watch ]]; then
  printf 'Usage: ecs-tunnel.sh [--watch]\n' >&2
  exit 2
fi
trap 'exit 0' INT TERM
delay=5
while true; do
  started=$SECONDS
  if "$cli" ssh "${options[@]}"; then exit 0; fi
  if ((SECONDS-started>=60)); then delay=5; fi
  printf 'SSH tunnel disconnected. Retrying in %ss.\n' "$delay" >&2
  sleep "$delay"
  if ((delay<40)); then delay=$((delay*2)); fi
done
