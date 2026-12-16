# Engineering tradeoffs

| Choice | Benefit | Cost or remaining risk |
|---|---|---|
| Receipt and outbox owned by restaurant | One database transaction can reserve an order and durably schedule publication | Utils depends on orders during verification. A failed submission requires webhook redelivery or reconciliation |
| Receipt as inbox | Unique payment identity protects monetary state on replay | Rider fanout uses separate progress records. Other mutations have partial protection |
| Lease and conditional update | Multiple relay workers recover expired work | Polling and sequential confirms add delay. Batch only after measuring lag |
| MongoDB transactions and unique indexes | Checkout rollback, assignment and payment guards survive concurrent calls | Single-node lab offers no failover. Active assignment uniqueness requires index creation before writes |
| Shared database | Preserves data model and existing admin reads | Weak isolation between services. Split credentials and narrow permissions before launch |
| Redis Socket.IO adapter | Multi-instance room broadcasts | Pub/Sub can drop messages. Acknowledged HTTP delivery does not prove UI receipt |
| Outbox stores notification payload | Retry without rereading changed state | Sensitive business data needs restricted storage, retention and deletion. Avoid logging documents |
| Bounded lab workload | Validates complete business requests | Small, colocated data and different hosted runners do not establish capacity |
| No cache | Avoids stale menus and payment state | Search and history need realistic dataset explain plans before further work |

## Operational limits

Prometheus scrapes per-service request counts, error counts, latency histograms, process CPU and RSS. Auth, restaurant and rider expose Mongo command totals, times and pool counts. Restaurant and rider expose retries and quarantine attempts. The order relay exposes lag and terminal failures. Broker metrics need the RabbitMQ plugin. The Grafana dashboard and rules are under monitoring/. Proposed alerts are 1% request errors over five minutes sustained for five minutes, pool utilization over 85% for five minutes, outbox age above 60 seconds for two minutes, and any dead letters for 30 seconds. The error counter includes 4xx responses. Tune using real traffic before paging.

Correlation IDs are generated at the gateway and service boundary. Event IDs support deduplication. Full trace propagation through all downstream calls, atomic rider notification delivery, payment reconciliation after late capture, generalized mutation keys, full log redaction review and a production order-completion histogram remain open. k6 measures checkout-to-delivery elapsed time including the synthetic rider reset. The CI harness covers selected substantive cases and still contains legacy mock tests without outcome assertions. No OpenTelemetry trace backend is deployed. No alert delivery channel is configured.

Release gates should include an extended soak, zero abandoned workflows after restarts, dependency remediation including remaining moderate findings, external provider sandbox contract tests and browser journey verification. Do not infer production readiness from line coverage. Legacy assertion-light tests remain in the collection.
