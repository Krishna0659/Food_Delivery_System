#!/usr/bin/env bash
set -euo pipefail
export LAB_JWT=$(openssl rand -hex 32) LAB_INTERNAL=$(openssl rand -hex 32) LAB_BROKER=$(openssl rand -hex 24)
dc() { docker compose -p foodflow-faults -f compose.yaml "$@"; }
if [[ -n "$(dc ps -aq)" ]]; then echo "Existing fault lab detected"; exit 1; fi
trap 'dc down -v' EXIT
dc up -d --build --wait --wait-timeout 180
dc exec -T restaurant node seed.mjs 1
verify() {
  dc exec -T mongo mongosh --quiet foodflow_test --eval "const verifyCount=(a,b)=>{if(a!==b)throw Error('invariant failed')};$1"
}
eventually() {
  for i in {1..45}; do
    if verify "$1"; then return 0; fi
    sleep 1
  done
  return 1
}
dc stop realtime rabbit
dc exec -T restaurant node --input-type=module <<'NODE'
import fs from "node:fs";
import assert from "node:assert/strict";
const [{customer,addressId}]=JSON.parse(fs.readFileSync("/tmp/fixtures.json"));
async function post(host,route,body) {
  const response=await fetch("http://"+host+"/api/"+route,{method:"POST",
    headers:{"Content-Type":"application/json",authorization:"Bearer "+customer},
    body:JSON.stringify(body)});
  assert.equal(response.status,200);
  return response.json();
}
const {orderId}=await post("localhost:5001","order/new",{addressId,paymentMethod:"stripe"});
await post("utils:5002","payment/stripe/create",{orderId});
for(let i=0;i<5;i++) await post("utils:5002","payment/stripe/verify",{sessionId:"cs_test_"+orderId});
NODE
verify 'verifyCount(1,db.receipts.countDocuments());verifyCount(1,db.orders.countDocuments({settling:true}));verifyCount(1,db.outboxes.countDocuments({sent:null}))'
echo "PASS durable receipt under broker outage and five callbacks"
dc kill -s SIGKILL restaurant
dc start rabbit restaurant
eventually 'quit(db.receipts.countDocuments({applied:{$type:"date"}})===1 && db.orders.countDocuments({paymentStatus:"paid",status:"placed"})===1 && db.outboxes.countDocuments({destination:"socket",sent:null})===1 ? 0:1)'
echo "PASS producer death after commit and notification pending during realtime outage"
dc start realtime
eventually 'quit(db.outboxes.countDocuments({sent:{$type:"date"}})===2 && db.outboxes.countDocuments({destination:"socket"})===1 ? 0:1)'
echo "PASS realtime recovery"
dc restart rabbit
for i in {1..60}; do
  if dc exec -T restaurant node -e "fetch('http://127.0.0.1:5001/ready').then(r=>process.exit(r.ok?0:1))"; then
    verify 'verifyCount(1,db.receipts.countDocuments());verifyCount(1,db.orders.countDocuments({paymentStatus:"paid",status:"placed"}));verifyCount(0,db.outboxes.countDocuments({sent:null}))'
    echo "PASS broker reconnection and invariant checks"
    exit 0
  fi
  sleep 1
done
exit 1
