# Bank Clients Management

[![CI](https://github.com/najidnizar/bank-clients-management/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/najidnizar/bank-clients-management/actions/workflows/ci.yml)
![Java](https://img.shields.io/badge/Java-25-orange)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-4.1-brightgreen)
![Angular](https://img.shields.io/badge/Angular-22-red)

A banking back office for the **customer lifecycle**: onboarding, KYC compliance, identity documents and account opening — **Spring Boot microservices**, **Kafka**, **Keycloak**, an **Angular** frontend, observability, Docker, Kubernetes and CI.

Built as a portfolio project: every choice is an enterprise standard, sized to the need, and its reasoning is recorded in the **[analysis log](docs/ANALYSIS.md)**.

## Architecture

```mermaid
flowchart LR
    user([Bank staff]) --> web[Angular SPA<br/>nginx]
    user -. login PKCE .-> kc[Keycloak]
    web -->|/api + JWT| gw[API Gateway]
    gw --> onb[Onboarding]
    gw --> kyc[KYC]
    gw --> doc[Document]
    gw --> acc[Account]
    acc -->|HTTP + circuit breaker| onb
    onb -- customer events --> kafka[[Kafka]]
    kafka --> kyc & doc & acc
    doc --- s3[(MinIO)]
    eureka[Eureka] -.- gw
```

One PostgreSQL database per service. Every service validates the JWT.

## System design

What is in place, then what remains to do. Reasoning and trade-offs: [analysis log](docs/ANALYSIS.md).

**Architecture**
- Microservices by business capability, **database per service**, no shared library (independent deployments)
- Explicit **state machines** per aggregate, invalid transition → `409`; status history tables; business identifiers separate from UUIDs
- Layered services, DTOs + MapStruct, centralized exception handling, Flyway-only schemas
- **Event-driven** integration (Kafka, keyed by customer for ordering, idempotent consumers); synchronous call only where an immediate answer is required

**API**
- Versioned REST (`/api/v1`), OpenAPI contracts, server-side pagination / sort / search
- **Contract-first frontend**: TypeScript clients generated from the OpenAPI contracts

**Resilience**
- **Circuit breaker** (Resilience4j) on the synchronous call; client errors ignored, `503` with a clear message when the dependency is down

**Security**
- OAuth 2.0 / OIDC with **Keycloak** (realm as code), short-lived JWT with audience, **validated in every service** (defense in depth)
- Role rules with `@PreAuthorize`, **token relay** between services, audit columns with the real user, `401` / `403` tests
- SPA with **authorization code + PKCE**, tokens in memory, same-origin proxy (no CORS), documents streamed by the service with an audit log (no pre-signed links)

**Observability**
- **OpenTelemetry** traces (Tempo), Prometheus metrics, Grafana dashboard

**Testing**
- Unit and slice tests (`@WebMvcTest` with real security), **Testcontainers** PostgreSQL, frontend unit tests (Vitest)

**Delivery**
- Multi-stage, **non-root** images (amd64 + arm64) published to GHCR with immutable `sha-` tags
- CI on every push: build, tests, images; Docker Compose for development; **Kubernetes** with Helm, StatefulSets, probes, Gateway API
- Frontend image configured at runtime (**build once, deploy anywhere**)

### To do

- **Transactional outbox** (events are currently sent before the commit) and dead-letter topic
- **ProblemDetail (RFC 9457)** errors; required fields declared in the contracts; optimistic locking exposed through the API
- Replace **OpenFeign** (maintenance mode) with Spring **HTTP interface clients** (`@HttpExchange` + `RestClient`)
- Health-based startup order in Compose; retries with back-off on idempotent calls
- Client credentials for background calls, **BFF** for the browser, rate limiting, production Keycloak and secrets management
- Tracing through Kafka, centralized logs (Loki), dashboards provisioned as code
- Kafka integration test, **Playwright** end-to-end tests in CI, ArchUnit, coverage and static analysis
- Public cloud demo (k3s, HTTPS); **virtual threads** (Java 25)

## Quick start

```bash
cd infrastructure/docker
docker compose --profile apps up -d --build   # infrastructure + 6 services + frontend
cd ../.. && ./scripts/seed-demo-data.sh         # 30 customers, 14 accounts, through the API (needs jq)
```

| What | Where |
|---|---|
| Frontend | http://localhost:8090 — users `advisor`, `compliance`, `admin` (password = user name) |
| API gateway | http://localhost:8088 — token: `./scripts/get-token.sh advisor` |
| Swagger UI | `http://localhost:<service port>/swagger-ui/index.html` |
| Keycloak | http://localhost:8180 (`admin` / `admin`) |
| Grafana / Eureka | http://localhost:3000 · http://localhost:8761 |

Development: `docker compose up -d` (infrastructure only), services from the IDE with the `local` profile, frontend with `ng serve` in `frontend/` (port 4200, `/api` proxied). Tests: `./mvnw verify` per service (Docker needed for Testcontainers), `ng test` for the frontend. Kubernetes: `infrastructure/kubernetes/cluster-up.sh` then `deploy-services.sh` (kind, Helm, Gateway API).

## Services

| Service | Port | Responsibility |
|---|---|---|
| `customer-api-gateway` | 8088 | Single entry point, JWT validation, routing |
| `customer-onboarding-service` | 8080 | Customers: create, update, search, block / unblock / close; publishes events |
| `customer-kyc-service` | 8081 | KYC cases opened from events, review workflow |
| `customer-document-service` | 8082 | Identity documents: upload, list, audited download (MinIO) |
| `customer-account-service` | 8083 | Bank accounts; checks the customer synchronously |
| `service-discovery` | 8761 | Eureka |
| `frontend` | 8090 | Angular SPA served by nginx |

Access rules: any authenticated user reads; `ADVISOR` creates customers, opens accounts, uploads documents; `COMPLIANCE_OFFICER` reviews KYC cases; `ADMIN` blocks / closes customers and changes account status.

## Repository

```
services/          6 Spring Boot services (Java 25, Maven)
frontend/          Angular 22 application, Dockerfile, nginx configuration
infrastructure/    docker/ (Compose, Keycloak realm, monitoring) · kubernetes/ (kind, Helm, Gateway API)
scripts/           demo data, tokens, pull requests
bruno/             API collection with automatic tokens
docs/              ANALYSIS.md — decisions, history and backlog
```

<details>
<summary><b>Screenshots</b></summary>

**Tempo** — one request, one distributed trace across services.

![Distributed trace in Grafana Tempo](docs/images/tempo-trace.png)

**Grafana** — availability, JVM heap, request rate and p95 latency per service.

![Grafana dashboard](docs/images/grafana.png)

**Eureka** — all services registered.

![Eureka dashboard](docs/images/eureka.png)

**CI** — services built and tested in parallel, then images built.

![GitHub Actions pipeline](docs/images/ci-pipeline.png)

</details>
