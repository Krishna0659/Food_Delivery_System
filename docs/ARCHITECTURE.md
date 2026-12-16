# FoodFlow architecture

```mermaid
flowchart TD
  UI["React or k6"] --> GW["NGINX"]
  GW --> A["Auth"]
  GW --> O["Restaurant and orders"]
  GW --> U["Utils and payments"]
  GW --> R["Rider"]
  GW --> S["Realtime"]
  GW --> D["Admin"]
  U --> P["Isolated Stripe double"]
  U -->|verified receipt| O
  R -->|conditional assignment| O
  O --> M[("MongoDB")]
  A --> M
  D --> M
  R --> M
  O -->|leased outbox| Q[("RabbitMQ")]
  Q -->|payment| O
  Q -->|ready| R
  R --> S
  O --> S
  S <--> K[("Redis Pub/Sub")]
```

The diagram shows lab routing. The browser uses the gateway when VITE_GATEWAY_URL is set. Google sign-in and Cloudinary uploads need separate non-production configuration. Benchmarks start with synthetic signed identities and images. Redis connects Socket.IO rooms across replicas. Clients use WebSocket transport.

```mermaid
sequenceDiagram
  participant U as Utils
  participant O as Orders
  participant M as MongoDB
  participant Q as RabbitMQ
  participant S as Realtime
  U->>O: Submit verified provider receipt
  O->>M: Transaction A stores receipt, settlement flag and event
  O-->>U: 202 after commit
  O->>Q: Publish mandatory persistent event
  Q-->>O: Confirm or return
  O->>M: Mark publication sent after confirm
  Q->>O: Deliver payment
  O->>M: Transaction B marks receipt applied, order paid, notification pending
  O-->>Q: Acknowledge after commit
  O->>S: Emit restaurant notification
  alt HTTP accepted
    O->>M: Mark notification sent
  else Failure
    O->>M: Reschedule with jitter or quarantine
  end
```

### Contracts

| Caller | Endpoint | Invariant |
|---|---|---|
| Customer | POST /api/order/new | Address belongs to caller. Cart removal and order creation commit together |
| Checkout | POST /api/payment/create or /stripe/create under the payment prefix | Customer token forwarded to orders, provider choice matches order |
| Provider | POST /api/payment/stripe/webhook or /api/payment/razorpay/webhook | Signed raw body, provider-specific verification |
| Utils | POST /api/order/receipt | Service key, order binding, provider, minor units and INR checked |
| Seller | PUT /api/order/:orderId | Owned restaurant and legal paid predecessor |
| Rider | POST /api/rider/accept/:orderId | Verified available rider and conditional order assignment |
| Rider | PUT /api/rider/order/update/:orderId | Forwarded rider identity and optional expectedStatus |
| Customer | POST /api/order/:id/cancel | Pending, owned, unsettled order only |

The internal service key is a shared trust boundary. The gateway strips that header and denies direct access to internal paths. Use network isolation and workload-specific identities before any external deployment.
