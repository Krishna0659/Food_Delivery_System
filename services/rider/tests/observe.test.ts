import express from "express";
import request from "supertest";
import { observe } from "../src/observe";
test("overload is bounded and metrics contain no request path identifiers",async()=>{
  const app=express();
  observe(app);
  app.get("/:id",(_,res)=>res.sendStatus(200));
  await request(app).get("/private-reference").expect(200);
  process.env.MAX_INFLIGHT="0";
  try { await request(app).get("/private-reference").expect(503); }
  finally { delete process.env.MAX_INFLIGHT; }
  const metrics=await request(app).get("/metrics").expect(200);
  expect(metrics.text).toContain("http_requests_total 2");
  expect(metrics.text).not.toContain("private-reference");
});
