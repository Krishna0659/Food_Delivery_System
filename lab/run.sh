#!/usr/bin/env bash
set -euo pipefail
export LAB_JWT=$(openssl rand -hex 32) LAB_INTERNAL=$(openssl rand -hex 32) LAB_BROKER=$(openssl rand -hex 24)
export COMPOSE_PROJECT_NAME=foodflow-lab
dc() { docker compose -f compose.yaml -p foodflow-lab "$@"; }
tmp=$(mktemp -d)
if [[ -n "$(dc ps -aq)" ]]; then echo "Use a clean isolated lab"; exit 1; fi
trap 'dc down -v; rm -f "$tmp/restarted" "$tmp/fixtures.json" "$tmp/test.js"; rmdir "$tmp"' EXIT
git rev-parse HEAD
lscpu | grep -E '^CPU\(s\)|Model name'
free -m
echo "restaurant replicas=${REPLICAS:-1} fixtures=${VUS:-1} profile=${PROFILE:-smoke}"
dc up -d --build --scale restaurant="${REPLICAS:-1}" --wait --wait-timeout 180 || { dc logs setup; dc ps -a; exit 1; }
dc exec -T --index 1 restaurant node seed.mjs "${VUS:-1}"
dc exec -T --index 1 restaurant cat /tmp/fixtures.json >"$tmp/fixtures.json"
cp k6-load-test.js "$tmp/test.js"
(
  for i in {1..12}; do
    sleep 5
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' $(dc ps -q)
    dc exec -T rabbit rabbitmqctl -q list_queues name messages_ready messages_unacknowledged
  done
) &
sampler=$!
if [[ "${PROFILE:-smoke}" == recovery ]]; then
  ( sleep 25; docker restart -t 5 "$(dc ps -q restaurant | head -1)" && touch "$tmp/restarted" ) &
  injector=$!
fi
set +e
docker run --rm --user "$(id -u):$(id -g)" --network foodflow-lab_default \
  -e SHORT_LAB="${SHORT_LAB:-0}" -e PROFILE="${PROFILE:-smoke}" -e VUS="${VUS:-1}" -v "$tmp:/work:ro" \
  grafana/k6:1.2.3 run /work/test.js
result=$?
set -e
if [[ -n "${injector:-}" ]]; then wait "$injector"; test -f "$tmp/restarted"; fi
kill "$sampler" 2>/dev/null || true
wait "$sampler" 2>/dev/null || true
docker stats --no-stream $(dc ps -q)
for i in {1..30}; do
  if dc exec -T mongo mongosh --quiet foodflow_test --eval '
    const count=db.receipts.countDocuments();
    const sent=db.getCollection("outboxes").countDocuments({sent:{$exists:true}});
    printjson({count,sent});
    quit(count>0 && sent===count*12 && db.receipts.countDocuments({applied:null})===0 &&
      db.getCollection("outboxes").countDocuments({sent:null})===0 &&
      db.orders.countDocuments({settling:false,status:"delivered",paymentStatus:"paid"})===count ? 0 : 1)
  '; then exit "$result"; fi
  sleep 1
done
exit 1
