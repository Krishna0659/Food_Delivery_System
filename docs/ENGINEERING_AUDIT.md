# FoodFlow engineering audit

Source 31e58d0b3ba23ab7713eef6d5fac1d85e85146dc. Paths relative to services/ unless rooted with /. Reconstructed file inventory from four commits through GitHub. Reviewed source and test configuration, excluding secret contents, binary assets and setup PDF. This is a static risk assessment, not evidence of exploitation or completed repairs.

[Fresh baseline](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49885072303) checked out the immutable source. 11 assertions passed across two suites. Four services blocked before assertions. No defensible count of nine failing tests. See evidence/baseline.json. Previous build run 36238048057 recorded TS6059.

|ID|Severity|Source|Cause and failure|Remedy|Regression|
|---|---|---|---|---|---|
|F1|High|auth/package-lock.json:1, auth/package.json:16-24|Missing optional peer resolution for gcp-metadata 7.0.1 blocks npm ci|Regenerate lock with supported npm|Clean install|
|F2|High|restaurant/jest.config.cjs:4, rider/jest.config.cjs:4|Missing environment prevents discovery|Use Node and existing Mongo hooks|Run against isolated Mongo|
|F3|High|utils/tests/payment.test.ts:91-110|Undeclared mongoose import and simulated consumer prevent real proof|Use fixed fixture and add real consumer test|Duplicate payment delivery|
|F4|High|admin/tsconfig.json:2-4 and sibling service configs, /.github/workflows/test.yml:37-42|Default include pulls tests outside src, CI and Docker disagree on Node|Include src and compile tests separately with Jest, pin runtime|Build every service|
|F5|Critical|utils/src/controllers/payment.ts:31-56,109-136|Razorpay signature lacks local order binding and Stripe session existence is treated as payment|Check provider status, receipt, amount, currency and stored checkout identity|Unpaid, wrong order and mismatched currency must never publish|
|F6|Critical|restaurant/src/controllers/order.ts:165,464, realtime/src/routes/internal.ts:7|Missing key equals missing header|Require configured key and reject missing credentials|Unset both and assert rejection|
|F7|High|utils/src/config/payment.producer.ts:9-19, restaurant/src/config/order.publisher.ts:6-11, restaurant/src/config/rabbitmq.ts:8-16|Publishing without confirms or mandatory routing can silently drop events, ready queue name differs|Confirm and handle returns, persist before publishing|Stop broker and remove binding|
|F8|Critical|restaurant/src/config/payment.consumer.ts:21-65|Paid flag suppresses replay after failed emit, exception leaves delivery open|Commit inbox, payment and notification together, retry notification independently|Kill between commit and ack|
|F9|High|rider/src/config/orderReady.consumer.ts:10-76|Unbounded deliveries, empty searches and failed posts acknowledged|Limit prefetch and retry with dead letters|Stop realtime and restore|
|F10|High|restaurant/src/controllers/order.ts:129-155|Cart deletion outside order insert permits duplicate checkout|Use transaction and unique scoped idempotency key|Parallel submissions|
|F11|High|restaurant/src/controllers/order.ts:242-278,389-425|Allowed target without predecessor, ignored null assignment, stale payload|Conditional update and unique active rider index|Race two riders and skip preparation|
|F12|Critical|rider/src/controllers/rider.ts:278-296, restaurant/src/controllers/order.ts:470-521|Caller identity lost on delivery update|Forward authenticated rider and compare in write|Other rider attempts pickup|
|F13|High|auth/src/controllers/auth.ts:21-23, realtime/src/socket.ts:44-57|Access token in URL and room identifiers logged, process-local fanout|Header transport, redact, shared adapter|Check logs and cross-replica room delivery|
|F14|Medium|admin/src/config/db.ts:6-14, restaurant/src/index.ts:15-34, auth/src/index.ts:19-22|Readiness and pool limits absent, requests can precede connection|Await dependencies, bound wait|Saturate pool and test readiness|
|F15|High|/k6-load-test.js:71,96,107,123|Invalid fixtures and accepted error statuses inflate success|Seed real records and verify durable outcomes|Force 401,404,500 and fail run|
|F16|High|restaurant/tests/restaurant.integration.test.ts:87-106, auth/tests/auth.integration.test.ts:38-54|Configurable test URI paired with dropDatabase|Enforce loopback and named test databases|Reject non-test URI before connection|
|F17|Medium|admin/Dockerfile:1-21 and sibling Dockerfiles, /docker-compose.test.yml:1-20|Mutable installs and no transactional topology|Use locked builds and replica set|Cold start on empty volumes|
|F18|High|utils/src/routes/payment.ts:11-14|Browser callbacks only, no signed webhook endpoint or replay ledger|Add authenticated checkout and durable provider reconciliation|Close browser after capture|
|F19|Medium|restaurant/src/controllers/order.ts:212-220,327-333, restaurant/src/models/Order.ts:141-151|Unbounded history and TTL only|Compound indexes and stable cursors|Explain scans on seeded data|
|F20|High|utils/src/index.ts:17-18, realtime/src/routes/internal.ts:13-22|Large request limit and unrestricted internal event names|Separate upload budget and validate payloads|Oversize and unknown event tests|

Treat historical environment files as sensitive. Rotate any previously tracked credentials outside this branch. The environment files were untracked on the development branch. No production connection needed.

## Follow-up evidence

The unmodified checkout failed before four services reached assertions. [Intermediate CI](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49885685461) reproduced eight auth integration failures under one setup hook and one pending-order rider request that never returned. The auth error surfaced as missing driver metadata after removing nested connection retries. MongoDB documents the Jest runtime adapter problem in [NODE-7832](https://jira.mongodb.org/browse/NODE-7832). The tests supply the OS adapter explicitly. Node 24 with its bundled npm accepted the auth lock, and a later lock refresh upgraded the driver. The rider handler now rejects invalid state and identity.

[Verified CI](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49893148601) compiled all services, built the frontend and passed 199 Jest tests without forceExit. The original line references above describe the starting revision. The browser also previously exposed a service key through frontend/src/components/RiderOrderMap.tsx:91-101. The new location route authenticates the caller, checks the active order and derives the room on the server. Rotate previously distributed keys. No rotation or history rewrite was performed.

## Final service verification

[CI run 49894241475](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49894241475) on 3bd59ad04a45015eef1a066db20e6509a2a68916 passed all seven jobs after the additional rider-inbox replay test. The [sanitized extracts](evidence/ci.txt) retain the test counts, coverage and dependency scan summaries. The production audit gate fails on high and critical issues. Moderate findings remain. Development dependencies and the frontend require separate remediation.

|Service|Passed Jest tests|Lines|
|---|---:|---:|
|restaurant|128|82.21%|
|rider|19|84.09%|
|auth|24|85.8%|
|admin|9|96.38%|
|realtime|4|100%|
|utils|16|89.18%|
