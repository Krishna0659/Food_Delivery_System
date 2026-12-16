# Consistency model

The order document is authoritative. Placed with pending payment is a draft. Placed with paid status is eligible for seller acceptance. A receipt removes the draft TTL and reserves settlement. The applied timestamp on that unique receipt is the persistent consumer inbox. A duplicate event can be acknowledged once that timestamp exists. A duplicate notification can still reach a connected client.

```mermaid
flowchart TD
  A["Placed, pending"] -->|cancel before settlement| C["Cancelled"]
  A -->|verified receipt| B["Settling"]
  B -->|apply event| P["Placed, paid"]
  P --> E["Accepted"]
  E --> F["Preparing"]
  F --> G["Ready for rider"]
  G -->|seller re-offer| G
  G --> H["Rider assigned"]
  H --> I["Picked up"]
  I --> J["Delivered"]
```

* The idempotency key for checkout is scoped to the authenticated customer. Changing payment method or address on a replay conflicts. It expires with a deleted draft. Replays without keys and simultaneous cart changes still require client reconciliation.
* Receipt identity is a hash of provider and payment ID, with one receipt per order. A concurrent duplicate may encounter a transient duplicate-key error. Retry with the same provider identity. No automatic refunds exist for a capture arriving after expiry or cancellation.
* Conditional writes serialize assignment, pickup and delivery. A partial unique index blocks a rider taking two active orders. Rider availability changes in another service and can diverge after a crash. Check the authoritative current order before restoring availability.
* The relay claims one job at a time with a 30-second lease. It may publish twice when the confirm succeeds but the sent update fails. Payment effects are transactional. The rider inbox records successful recipients and completion per event. A crash between socket emission and the subsequent inbox write can repeat that hint. Concurrent copies can overlap. Reload order state on reconnect. Successful HTTP emission does not establish client receipt.
* Delivery attempts are bounded. Outbox attempts stop at 15. Consumer delays are 1, 3, 8 and 20 seconds plus jitter. Quarantined work requires investigation and deliberate replay. Classic queues and a single broker do not guarantee survival of permanent broker storage loss. No exactly-once guarantee is made.
* No business-data cache was introduced. Redis carries ephemeral room notifications only. Global event ordering is not guaranteed across competing relay workers.
