# Isolated deployment

Use Node 24.20.0, Docker with Compose v2, Bash, Git and OpenSSL on Linux or WSL. The complete backend runs on an isolated Compose network. MongoDB 7.0.16 is a single member of rs0. RabbitMQ 4.1.4 management, Redis 7.4.2, NGINX and a local Stripe protocol double run alongside the six services. Only the gateway binds to loopback port 8080 by default. No live provider keys are needed.

## Reproducible runs

```bash
bash lab/run.sh
PROFILE=baseline VUS=10 REPLICAS=1 bash lab/run.sh
PROFILE=baseline VUS=10 REPLICAS=2 bash lab/run.sh
bash faults/recovery.sh
```

Each command uses fresh disposable data. Use one lab at a time. The scripts refuse existing containers for their project and remove lab volumes on exit. The seed process writes temporary JWTs inside the first restaurant container, then passes them to k6 via a temporary read-only directory. Never upload that directory. The persistent manual setup below uses the same isolated synthetic provider.

```bash
export LAB_JWT=$(openssl rand -hex 32)
export LAB_INTERNAL=$(openssl rand -hex 32)
export LAB_BROKER=$(openssl rand -hex 24)
export LAB_GRAFANA=$(openssl rand -hex 24)
docker compose -f compose.yaml -f monitoring/compose.yaml up -d --build --wait --scale restaurant=2 --scale realtime=2
docker compose exec -T rabbit rabbitmq-plugins enable rabbitmq_prometheus
docker compose exec -T --index 1 restaurant node seed.mjs 10
```

Seed once against empty lab volumes. Open Grafana on localhost port 3000 with the generated admin password. Inspect targets on localhost port 9090. The monitoring overlay is optional and requires separate validation. Tear down the containers using `docker compose -f compose.yaml -f monitoring/compose.yaml down`. Preserve any volumes you intend to keep.

The existing React application runs separately via npm ci and npm run dev from frontend with VITE_GATEWAY_URL=http://localhost:8080. WebSocket clients use the same origin. Never put internal credentials into Vite configuration. The gateway URL is a public frontend setting. Set VITE_STRIPE_PUBLISHABLE_KEY only to an appropriate sandbox publishable key when testing the UI. The synthetic provider returns an inert URL consumed by k6. Interactive OAuth, image uploads and browser payment redirects require appropriately configured test integrations. Browser E2E is outside the measured workload.

## CI and configuration

The authoritative test setup is .github/workflows/test.yml. It starts loopback MongoDB with a writable primary and a separate RabbitMQ container for the transport suites. Jest test databases are disposable. The crash harness uses fixed loopback lab services. Use dedicated runners. For host-side integration tests, docker compose -f docker-compose.test.yml up -d --wait starts disposable infrastructure on 127.0.0.1. Use separate clean databases per suite. The CI service matrix sets MONGO_TEST_URI to mongodb://127.0.0.1:27017/SERVICE_test?replicaSet=rs0 with SERVICE replaced by the service directory name. Run npm ci, npm run build and npm run test:coverage in each service with the same environment as the matrix. The CI lint pass targets unreachable code and debugger statements only.

DB_POOL_SIZE defaults to 20 and MAX_INFLIGHT to 128 per process. Budget database connections across all replicas before increasing either. HTTP traffic is limited to 300 requests per second per source address at the lab gateway with burst 100. A shared NAT can throttle multiple customers together. Database discovery, health, transport heartbeat and driver limits are defined in compose.yaml and service configuration.

Before any separate deployment, inventory existing duplicate rider assignments before building the unique partial index, migrate legacy unversioned messages deliberately, enable network isolation, rotate historical keys, and configure fresh JWT, service and provider secrets through a secret manager. Stripe and Razorpay webhook signing secrets are distinct from API keys. Do not reuse the lab provider, sample values or test network for production.
