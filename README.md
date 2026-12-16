# FoodFlow — Event-Driven Food Delivery Platform

A portfolio lab for investigating what happens when checkout, payment processing, dispatch and realtime delivery fail independently. Six TypeScript services retain the React/Vite client and existing business roles.

## Run the isolated workflow

Use a clean Docker host with Compose v2, Bash and OpenSSL. From the repository root run `bash lab/run.sh`. This builds the services, generates ephemeral secrets, seeds one account set, completes a synthetic Stripe checkout and verifies the database after k6 exits. The script removes only its own disposable Compose project. Do not supply live credentials.

| Question | Evidence |
|---|---|
| How do requests and events travel? | [Architecture](docs/ARCHITECTURE.md) |
| Which original defects were identified? | [Engineering audit](docs/ENGINEERING_AUDIT.md) |
| What does a successful payment guarantee? | [Consistency](docs/CONSISTENCY_MODEL.md) |
| Which faults were actually exercised? | [Failure scenarios](docs/FAILURE_SCENARIOS.md) |
| What was measured? | [Benchmarks](docs/PERFORMANCE_BENCHMARKS.md) and [evidence](docs/evidence/) |
| How do I run multiple replicas? | [Deployment](docs/DEPLOYMENT.md) |
| What remains before a real launch? | [Tradeoffs](docs/ENGINEERING_TRADEOFFS.md) |

The previous benchmark counted failed requests as successes. Its advertised throughput and error rates are withdrawn. No payment funds move in this lab.

## Verification

[200 Jest tests and frontend build](https://github.com/Krishna0659/Food_Delivery_System/actions/runs/49894241475) passed at the final service revision. The separate API restart benchmark failed the strict zero-error check. See the [measured scope and limitations](docs/PERFORMANCE_BENCHMARKS.md) before quoting performance numbers.
