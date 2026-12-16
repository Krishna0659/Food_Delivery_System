# FoodFlow performance evidence

## Findings

The clean, two-minute steady run completed 1,523 deliveries at 12.61 per second with a 1.15 s workflow p95. This is an observed point at 10 VUs. Maximum sustainable throughput is unknown. The original benchmark accepted error statuses, so a before/after speedup cannot be calculated.

Both 10-VU baselines passed. Going from one to two restaurant processes coincided with 5.36 to 9.25 successful workflows/s and 2.60 to 1.75 s workflow p95. HTTP p95 went from 97.73 to 103.22 ms. Queueing and polling affect end-to-end latency differently from individual requests. The CPU model changed, restaurant CPU allocation doubled, and each topology was sampled once. The comparison cannot establish scaling efficiency.

## Results

Each row links to sanitized raw CI excerpts containing the revision, runner, fixture count, operation trends where collected, sampled resources and terminal checks. VUs are peak concurrent users. Seconds include completion of in-flight iterations. Latencies cover successful workflows only. HTTP errors include failed requests. The business failure denominator is all attempted iterations.

|Run|Order replicas|VUs|Elapsed|Delivered by k6|Success/s|HTTP/s|Workflow median / p95 / p99|Business errors|Gate|
|---|---:|---:|---|---:|---:|---:|---|---:|---|
|[smoke](evidence/smoke.txt)|1|1|00m00.4s|1|2.24|33.59|446ms / 446ms / 446ms|0.00%|PASS|
|[one](evidence/one.txt)|1|10|1m01.3s|329|5.36|123.03|1.79s / 2.6s / 2.99s|0.00%|PASS|
|[two](evidence/two.txt)|2|10|1m00.7s|561|9.25|171.27|993ms / 1.75s / 1.92s|0.00%|PASS|
|[stress](evidence/stress.txt)|2|10|1m30.6s|875|9.66|174.82|843ms / 1.3s / 1.59s|0.00%|PASS|
|[spike](evidence/spike.txt)|2|10|0m40.1s|475|11.85|205.10|740ms / 1.1s / 1.33s|0.00%|PASS|
|[steady](evidence/steady.txt)|2|10|2m00.8s|1523|12.61|224.44|759ms / 1.15s / 1.37s|0.00%|PASS|
|[short-soak](evidence/short-soak.txt)|2|1|3m00.2s|658|3.65|58.91|241ms / 423.89ms / 578.15ms|0.00%|PASS|
|[restart](evidence/restart.txt)|2|10|2m00.0s|1031|8.59|331.49|992ms / 1.51s / 1.8s|93.84%|FAIL|
|[restart-repeat](evidence/restart-repeat.txt)|2|10|2m00.5s|1408|11.69|205.24|823ms / 1.21s / 1.54s|0.07%|FAIL|
|[smoke-repeat](evidence/smoke-repeat.txt)|2|1|00m00.8s|1|1.29|19.28|778ms / 778ms / 778ms|0.00%|PASS|

|Run|Commit|Runner CPU model|RAM MiB|HTTP median / p95 / p99|HTTP failures|
|---|---|---|---:|---|---|
|smoke|36a678f3b850e4573b142326e113041340245365|6975P-C|15700|9.58ms / 77.06ms / 78.71ms| 0 out of 15|
|one|622fb37f8fb91bf86ec2576682f13818adf021b1|6973P-C|15982|10.88ms / 97.73ms / 189.81ms| 0 out of 7545|
|two|622fb37f8fb91bf86ec2576682f13818adf021b1|9V74|15983|13.05ms / 103.22ms / 194.71ms| 0 out of 10390|
|stress|a228f49c5ff216008ee8055bb2ef4a27660be1e3|9V45|15983|10.76ms / 79.67ms / 134.14ms| 0 out of 15840|
|spike|a228f49c5ff216008ee8055bb2ef4a27660be1e3|6975P-C|15700|11.7ms / 81.2ms / 125.46ms| 0 out of 8219|
|steady|a228f49c5ff216008ee8055bb2ef4a27660be1e3|6975P-C|15700|9.93ms / 77.03ms / 126.47ms|0 out of 27107|
|short-soak|a228f49c5ff216008ee8055bb2ef4a27660be1e3|9V45|15983|4.93ms / 12.34ms / 36.53ms| 0 out of 10617|
|restart|a228f49c5ff216008ee8055bb2ef4a27660be1e3|9V45|15983|5.96ms / 72.7ms / 115.69ms|11573 out of 39784|
|restart-repeat|986f598ea468d79f8fb0ee22f50c7ee77f2c6867|6975P-C|15700|11.73ms / 92.87ms / 167.58ms|1 out of 24727|
|smoke-repeat|986f598ea468d79f8fb0ee22f50c7ee77f2c6867|8573C|15982|22.24ms / 128.05ms / 135.99ms| 0 out of 15|

All runners reported four logical CPUs. Each API container was limited to 0.5 CPU and 384 MiB. All services except restaurant had one replica. MongoDB, Redis, RabbitMQ, NGINX, the provider double and k6 shared the runner. Different hosted machines and cold starts introduce noise. Smoke rates extrapolate one sample and have no capacity meaning.

## Workload and gates

Each VU had a separate customer, seller, rider, restaurant, menu item, address, preloaded cart and delivered order. Every iteration searched geographically, checked or replenished a cart, created an order, initiated and verified a local Stripe payment, polled until paid, advanced the seller state three times, accepted the order, picked up and delivered it, checked final state, and restored rider availability. Authentication used seeded signed JWTs. No external financial, Google or media calls were part of the workload. RabbitMQ, MongoDB and the realtime HTTP handler were real. No physical rider or browser receipt was measured.

The payment-event trend includes verify HTTP and 150 ms polling resolution. Order-of-magnitude differences below the polling interval cannot be interpreted. Every happy-path request requires 200 plus a business predicate. Gates require all checks, zero HTTP errors, at least one completion, under 1% failed workflows and workflow p95 below five seconds. The later runs also require 12 sent jobs per receipt, applied receipts, no unsent jobs and matching paid-delivered counts. The original smoke only checked pending work and final counts, and reported 12 sent jobs. Completion of socket jobs means accepted by realtime. It is not a browser acknowledgement.

The seeded user order-history explain plan examined one index key and one document. The query shape is equality on user and payment status, descending _id and a limit of 50. This is a small-data sanity check only. The one-replica baseline sampled restaurant CPU at 45.50–51.08% of one core against a 50% quota, with up to 75.48 MiB RSS-equivalent Docker memory usage. The two-replica baseline sampled peaks of 48.93% and 53.36%. Short sampling windows can cross quota boundaries. Samples are in the evidence files and are not continuous peak measurements. The test stopped at 10 VUs. Stages 50, 100, 250, 500 and 1,000 are unmeasured. Stress did not establish a breaking point. The three-minute shortened soak is insufficient for leak analysis. The default local soak runs for one hour.

## Why both recovery tests failed

The first abrupt restart caused 502s. The harness then added another cart item on subsequent iterations without accounting for interrupted work. Quantity checks failed and the resulting rapid traffic triggered 429s. The run ended with 1,040 receipts and 12,408 sent jobs. The 93.84% error figure includes this cascading harness failure. Do not use it as an availability estimate.

The repeat run cleared interrupted carts, paced failures and checked that the restart occurred. One cart addition returned 502. The exact HTTP error count was 1 of 24,727 even though k6 rounded the percentage to 0.00%. The business failure count was 1 of 1,409. All 1,408 successful purchases reconciled with 16,896 sent jobs. The zero-error gate still failed. Keep this result until a new experiment demonstrates a successful drain or idempotent replay mechanism.

## Reproduction

Use the revision in the table for each run and the commands in [deployment](DEPLOYMENT.md). Set PROFILE to smoke, baseline, steady, stress, spike, soak or recovery, REPLICAS to the restaurant count, and VUS to the dataset size. Set SHORT_LAB=1 for the shortened runs. The first recovery run predates fixture reset. Do not repeat its busy failure loop. Later changes including rider inbox persistence and stricter cart checks have not been benchmarked at all profiles. Use the measurements only for their listed revisions.
