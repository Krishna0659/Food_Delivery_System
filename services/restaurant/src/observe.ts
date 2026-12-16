import { pool } from "./config/db.js";
import { brokerStats } from "./config/rabbitmq.js";
import type { Express } from "express";
import { randomUUID } from "node:crypto";

export function observe(app: Express) {
  let active = 0, total = 0, errors = 0, seconds = 0;
  const buckets = [0.01,0.025,0.05,0.1,0.25,0.5,1,2,5,10,Infinity];
  const counts = buckets.map(() => 0);
  app.get("/metrics", (_, res) => {
    const cpu = process.cpuUsage();
    res.type("text/plain").send([
      "process_resident_memory_bytes " + process.memoryUsage().rss,
      "process_cpu_seconds_total " + (cpu.user + cpu.system) / 1e6,
      "db_pool_checked_out " + pool.used,
      "db_pool_max " + Number(process.env.DB_POOL_SIZE || 20),
      "db_command_seconds_sum " + pool.seconds,
      "db_command_seconds_count " + pool.commands,
      "db_failures_total " + pool.failures,
      "consumer_retries_total " + brokerStats.retries,
      "consumer_dead_total " + brokerStats.dead,
      "http_inflight " + active,
      "http_requests_total " + total,
      "http_errors_total " + errors,
      "http_duration_seconds_count " + total,
      "http_duration_seconds_sum " + seconds,
      ...buckets.map((b,i) => 'http_duration_seconds_bucket{le="' + (isFinite(b)?b:"+Inf") + '"} ' + counts[i]),
    ].join("\n") + "\n");
  });
  app.use((req,res,next) => {
    const id = req.get("x-correlation-id");
    const correlationId = id && /^[0-9a-f-]{32,36}$/i.test(id) ? id : randomUUID();
    res.set("x-correlation-id",correlationId);
    const start = performance.now();
    active++;
    res.once("close", () => {
      active--; total++;
      const status = res.writableFinished ? res.statusCode : 499;
      if (status >= 400) errors++;
      const duration = (performance.now()-start)/1000;
      seconds += duration;
      buckets.forEach((b,i) => { if (duration<=b) counts[i] = counts[i]! + 1; });
      console.info(JSON.stringify({ correlationId, method:req.method, status, duration }));
    });
    if (active > Number(process.env.MAX_INFLIGHT || 128)) {
      res.set("Retry-After","1").sendStatus(503);
      return;
    }
    next();
  });
}
