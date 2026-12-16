import http from "k6/http";
import { check, sleep, fail } from "k6";
import { Rate, Trend, Counter } from "k6/metrics";
const users = JSON.parse(open("./fixtures.json"));
const profile = __ENV.PROFILE || "smoke";
const vus = Number(__ENV.VUS || 1);
if (!users.length || users.length < vus || ![1,10,50,100,250,500,1000].includes(vus)) throw Error("Invalid fixture count or stage");
const broken = new Rate("business_failed"), success = new Counter("business_success");
const latency = new Trend("workflow_ms",true), paid = new Trend("payment_event_ms",true);
const profiles = {
  smoke:{vus:1,iterations:1},baseline:{vus,duration:"1m"},steady:{vus,duration:__ENV.SHORT_LAB==="1"?"2m":"5m"},
  stress:{stages:[{duration:"30s",target:vus},{duration:"1m",target:vus}]},
  spike:{stages:[{duration:"5s",target:vus},{duration:"30s",target:vus},{duration:"5s",target:1}]},
  soak:{vus,duration:__ENV.SHORT_LAB==="1"?"3m":"1h"},recovery:{vus,duration:__ENV.SHORT_LAB==="1"?"2m":"3m"}
};
if (!profiles[profile]) throw Error("Unknown profile");
export const options = { ...profiles[profile], summaryTrendStats:["med","p(95)","p(99)","max"],
  systemTags:["name","status","method","scenario","expected_response"],
  thresholds:{business_failed:["rate<0.01"],business_success:["count>0"],checks:["rate==1"],
    http_req_failed:["rate==0"],workflow_ms:["p(95)<5000"]} };
const operations = {};
for (const name of ["search","cart","cart_add","create","init","verify","assignment","delivery"])
  operations[name]=new Trend(name+"_ms",true);
function call(name,method,path,token,body,validate,extra={}) {
  const res = http.request(method,"http://gateway/api/"+path,body?JSON.stringify(body):null,{
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+token,...extra},
    tags:{name},timeout:"8s",redirects:0});
  if(operations[name]) operations[name].add(res.timings.duration);
  if (!check(res,{[name]:r=>r.status===200 && validate(r.json())})) fail(name+" status="+res.status);
  return res.json();
}
let interrupted=false;
export default function () {
  const u = users[__VU-1], start = Date.now();
  let ok = false;
  try {
    call("search","GET","restaurant/all?latitude=28.45&longitude=77.58",u.customer,null,
      b=>b.success && b.restaurants.some(r=>r._id===u.restaurantId));
    if(interrupted) {
      call("reset_cart","DELETE","cart/clear",u.customer,null,b=>b.message==="Cart cleared successfully");
    }
    if (__ITER || interrupted) call("cart_add","POST","cart/add",u.customer,{restaurantId:u.restaurantId,itemId:u.itemId},b=>b.cart.quauntity===1);
    call("cart","GET","cart/all",u.customer,null,b=>b.subtotal===300 && b.cartLength===1);
    const id=call("create","POST","order/new",u.customer,{addressId:u.addressId,paymentMethod:"stripe"},
      b=>!!b.orderId && b.amount===307,{"Idempotency-Key":"lab-"+__VU+"-"+__ITER}).orderId;
    const session="cs_test_"+id;
    call("init","POST","payment/stripe/create",u.customer,{orderId:id},b=>b.url==="http://provider.invalid/"+session);
    const t=Date.now();
    call("verify","POST","payment/stripe/verify",u.customer,{sessionId:session},b=>b.message==="payment verified successfully");
    const read=()=>call("read","GET","order/"+id,u.customer,null,b=>b._id===id);
    while(read().paymentStatus!=="paid"){ if(Date.now()-t>10000) fail("payment deadline"); sleep(0.15); }
    paid.add(Date.now()-t);
    for(const status of ["accepted","preparing","ready_for_rider"])
      call("seller_"+status,"PUT","order/"+id,u.seller,{status},b=>b.order.status===status);
    call("assignment","POST","rider/accept/"+id,u.rider,{},b=>b.message==="Order accepted");
    for(const expectedStatus of ["rider_assigned","picked_up"])
      call("delivery","PUT","rider/order/update/"+id,u.rider,{expectedStatus},b=>b.message==="Order updated Successfully");
    const final=read();
    if(final.status!=="delivered" || final.paymentStatus!=="paid" || !final.riderId) fail("invariant");
    call("available","PATCH","rider/toggle",u.rider,{isAvailble:true,latitude:28.45,longitude:77.58},b=>b.rider.isAvailble===true);
    latency.add(Date.now()-start); success.add(1); ok=true;
  } finally {
    interrupted=!ok;
    broken.add(interrupted);
    if (interrupted) sleep(1);
  }
}
