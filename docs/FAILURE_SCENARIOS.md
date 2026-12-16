# Recovery experiments

## What was executed

| Experiment | Check | Evidence |
|---|---|---|
| Broker stopped during five payment callbacks | One durable receipt, one outstanding publication, order reserved | [Compose run](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49892399843) |
| Restaurant killed after receipt commit | Broker and API restarted. One applied receipt and paid order | Same Compose run |
| Realtime stopped before settlement | One pending socket job survives until realtime restarts, both original jobs sent | Same Compose run |
| Restart RabbitMQ | Readiness returns and pending count stays zero | Same Compose run |
| Publish to missing destination | Mandatory return rejects a publish even when broker confirms | transport.integration.test.ts |
| Poison and transient faults | Invalid JSON reaches DLQ, transient handler fails once then succeeds on retry | Same transport suite |
| Publisher killed before confirm callback | Actual AMQP publish runs before SIGKILL. A lease remains. Advancing the lab lease and replaying sends the event | [Process test](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49893148601) |
| Consumer killed after commit before acknowledgement | Real broker redelivery flag, paid order and one socket job after replay | Same process test |
| One-slot DB pool occupied by change stream | Concurrent ping hits bounded checkout error. Later ping succeeds and outbox invariant holds | Same process test |
| Two riders race | One 200 and one 409. Other rider and stale pickup rejected | receipt.integration.test.ts |
| Restaurant replica restarted under load | See failed thresholds and database reconciliation in [benchmarks](PERFORMANCE_BENCHMARKS.md) | Recovery k6 profile |

The initial recovery harness failed in the test harness because mongosh lacked assert.eq. The first child-process experiment attempted to consume before declaring its temporary queue. Both harness defects were corrected and rerun. The crash test calls the real channel method, then kills its own child before the confirmation callback. It deliberately permits either delivery outcome. It does not claim the first frame reached the broker.

## Investigating a failure

1. Stop load generation. Compare receipts, applied timestamps, paid orders and outbox jobs. A missing client notification alone cannot establish whether a charge occurred.
2. For broker outages, restore connectivity and verify readiness, oldest outbox age and queue depth. Allow in-flight leases to expire. Inspect retry and dead-letter queues separately.
3. For dead records, identify the failed dependency, validate the envelope version and compare the receipt ID with the authoritative order. A controlled replay must preserve the event identity. There is no automatic bulk redrive.
4. For partial rider workflows, check the current order and paid status before restoring rider availability. Never reissue a provider charge to repair a notification.
5. Alert on stale pending or settling orders and reconcile them against provider records before changing financial state. Automatic late-capture refunds and an operator reconciliation console remain outside this implementation.
