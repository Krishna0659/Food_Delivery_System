import http from "node:http";
const sessions = new Map();
http.createServer(async (req,res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const form = new URLSearchParams(body);
  if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
    const orderId = form.get("metadata[orderId]");
    const id = "cs_test_" + orderId;
    sessions.set(id,{id, object:"checkout.session", metadata:{orderId}, currency:"inr",
      amount_total:Number(form.get("line_items[0][price_data][unit_amount]")),
      payment_status:"paid", url:"http://provider.invalid/"+id});
  }
  const key = req.method === "POST" ? "cs_test_" + form.get("metadata[orderId]") : req.url.split("/").pop();
  res.writeHead(sessions.has(key)?200:404,{"Content-Type":"application/json"});
  res.end(JSON.stringify(sessions.get(key) || {}));
}).listen(8081);
