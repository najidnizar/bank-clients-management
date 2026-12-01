# Project analysis

The analysis and decision log of the project, back end and front end, in chronological order (dates from the Git history). Each topic lists what was decided, what was rejected, the known limits and what remains to do. The consolidated to-do list is the [Backlog](#backlog).

---

## 0. Goal and principles

A realistic banking back office: customer onboarding, KYC compliance, documents, accounts. Every element must show a skill used in the industry and its choice must be justified. Enterprise-standard choices, sized to the need; nothing superfluous.

**Decided**
- Monorepo (services, frontend, infrastructure, docs): one place to navigate, one CI.

**Rejected**
- Multi-repo: overhead for a single developer.

**Limits**
- CI must build only what changed as the repository grows (path filters).

---

## 1. Foundations — Customer onboarding (June–August 2026)

**Decided**
- Layered architecture, package by layer (`controller → service → repository`, `dto`, `mapper`, `exception`): the most common Spring structure; with one aggregate per service, the service boundary already plays the role of "package by feature".
- Entities never exposed: DTOs mapped with MapStruct; errors translated in one `@RestControllerAdvice`.
- Two identifiers: technical UUID and business customer number (`C000000001`, from a PostgreSQL sequence), readable on the phone and independent of the database key.
- Explicit state machine `ACTIVE ⇄ BLOCKED → CLOSED` (final), validated in the service layer; invalid transition → `409`.
- Status history table (old / new status, author, reason) for auditability.
- Optimistic locking (`@Version`); unique email.
- Search with JPA Specifications (last name contains, case-insensitive; status filter), server-side pagination and sort.
- Database per service, schema owned by Flyway only (`ddl-auto: validate`).

**Rejected**
- Hexagonal architecture: indirection not justified by CRUD and state-machine logic; kept as an option for a richer domain (e.g. KYC scoring).

**To do**
- Carry the optimistic lock through the API (`version` in the update request).

## 2. KYC and Account services (August–September 2026)

| Aggregate | States | Rules |
|---|---|---|
| KYC case | `NOT_STARTED → IN_PROGRESS → PENDING_REVIEW → APPROVED / REJECTED`; `EXPIRED` | One case per customer; opened automatically; expired when the customer is closed (unless under review) |
| Account | `PENDING → ACTIVE ⇄ BLOCKED → CLOSED` | Only for an existing customer; zero balance in the chosen currency; status history |
| Document | `UPLOADED` (`VALIDATED / REJECTED / EXPIRED` defined) | Metadata in PostgreSQL, file in S3-compatible storage (MinIO) |

## 3. Asynchronous communication — Kafka (October 2026)

Problem: when a customer is created or changes status, other services must react, without onboarding knowing them or depending on their availability.

**Decided**
- Onboarding publishes domain events (`CUSTOMER_CREATED`, `CUSTOMER_STATUS_CHANGED`) on topic `customer-events`; payload = ids and status only, no personal data.
- Message key = customer id: events of one customer stay in order.
- One consumer group per service; idempotent consumers (at-least-once delivery: a redelivered event never creates a second KYC case).
- Retries with fixed back-off.
- No shared library: each consumer owns its copy of the event contract, so services deploy independently.

**Rejected**
- Synchronous calls from onboarding to each service: temporal coupling.
- Shared event JAR: couples release cycles.

**Limits**
- Dual write: the event is sent inside the database transaction, before the commit. A rollback can publish a ghost event; a broker outage loses it.
- No dead-letter topic.
- Eventual consistency: the KYC case appears shortly after the customer (the UI shows "not created yet").

**To do**
- Transactional outbox, dead-letter topic; schema registry if the contract grows.

## 4. Observability (October 2026)

**Decided**
- OpenTelemetry tracing to Tempo, metrics to Prometheus, Grafana dashboard (availability, JVM heap, request rate, p95 latency). One trace spans gateway → account → onboarding.

**To do**
- Trace propagation through Kafka, Grafana provisioned from the repository, centralized logs (Loki) linked to traces, gateway metrics.

## 5. Synchronous call, discovery, gateway, delivery (26 October 2026)

Problem: an account must not be opened for an unknown customer. This needs an answer at request time, which events cannot give.

**Decided**
- Account → onboarding synchronous call, resolved by name through Eureka, protected by a Resilience4j circuit breaker (window 10, opens at 50 %, 10 s open, 3 trial calls): fail fast instead of piling up blocked threads.
- Error mapping: `404` → customer not found; `403` → access denied; `5xx`, timeout or open circuit → `503` service unavailable.
- (7 Nov) Client errors ignored by the circuit breaker: invalid requests must not open the circuit for everyone. Resilience4j calls the fallback for every exception, so there is one fallback per exception type; only the generic one reports unavailability.
- Spring Cloud Gateway (servlet) as single entry point; Eureka for discovery.
- Multi-stage Docker images (JDK build stage, non-root JRE runtime); Docker Compose with an `apps` profile.
- GitHub Actions: build and test per service in parallel, then images (amd64 + arm64) published to GHCR from `main`, tagged `latest` and `sha-<commit>`.
- Testcontainers PostgreSQL for integration tests (one container shared by the test classes).

**Rejected**
- Local replica of customers built from events: more storage and edge cases (a just-created customer could be rejected). Natural evolution if availability becomes an issue.

**Limits**
- The client is OpenFeign, now in maintenance mode.

**To do**
- Spring HTTP interface clients (`@HttpExchange`, `RestClient`, `@ImportHttpServices`).

## 6. Security — Keycloak, OAuth 2.0, JWT (2–7 November 2026)

**Decided**
- Keycloak with standard OAuth 2.0 / OpenID Connect; realm (roles, clients, demo users) versioned in Git and imported at startup. The code does not depend on Keycloak (Entra ID or Okta = new issuer and role mapping).
- Short-lived JWT (15 min) with a dedicated audience `bank-api`.
- Every service validates the token, not only the gateway (defense in depth).
- Keycloak realm roles mapped to Spring authorities `ROLE_*`; rules with `@PreAuthorize` on controller methods, next to the endpoint. Stateless, CSRF disabled (bearer token in a header, no cookie).
- Token relay on service-to-service calls made for a user: the downstream service applies its own rules to the real user.
- Audit columns filled with the authenticated user (`SYSTEM` for automatic operations).
- Security tests: `@WebMvcTest` with the real `SecurityConfig`; `401` without token, `403` with the wrong role, service never called.
- Swagger UI with bearer authentication; Bruno collection fetching tokens automatically.

| Role | Can |
|---|---|
| Any authenticated user | Read customers, KYC cases, accounts, documents; download documents |
| `ADVISOR` | Create / update customers, open accounts, upload documents |
| `COMPLIANCE_OFFICER` | Change KYC status |
| `ADMIN` | Block / unblock / close customers, change account status |

**Rejected**
- Validation at the gateway only: one network mistake would expose every endpoint.
- Token introspection: one call to Keycloak per request.
- Spring Authorization Server (building an identity provider); managed provider (cannot run locally).

**Limits**
- Token relay depends on the request thread; calls without a user (Kafka, jobs) cannot relay a token.
- Role converter duplicated per service; a JWT cannot be revoked before it expires.
- Development setup only: Keycloak dev mode, HTTP, demo passwords, password grant for CLI tools.

**To do**
- Client credentials for calls without a user; rate limiting; production Keycloak and secrets management.

## 7. Kubernetes (7–9 November 2026, removed 1 December 2026, see §10)

**Decided**
- Local kind cluster; infrastructure as StatefulSets with headless Services and one volume per pod; Keycloak realm from a ConfigMap built from the same JSON as Compose.
- One generic Helm chart for the 6 services, one values file per service.
- Gateway API (Traefik) as cluster entry point: the standard successor of Ingress, and the default of k3s for later cloud hosting.
- Startup, liveness and readiness probes on the actuator (no external dependency in liveness); memory limit with `MaxRAMPercentage=75`, no CPU limit (JVM throttling); configuration from environment variables, passwords from Secrets.
- Eureka and Spring Cloud Gateway kept on Kubernetes: same images and configuration for Compose and Kubernetes.
- Daily development stays on Docker Compose; Kubernetes frozen until cloud hosting.

**Limits**
- Eureka duplicates Kubernetes DNS discovery, Spring Cloud Gateway overlaps the Gateway API. Production path: call services by Service name, route with `HTTPRoute`, each service still validating JWTs.
- Single node, one replica, HTTP only, demo credentials in Git.

## 8. Frontend — Angular 22 (10–30 November 2026)

**Decided — stack and structure**
- Angular 22 (standalone, signals, zoneless), Angular Material, strict TypeScript: the enterprise and banking standard.
- One application split by feature (`core/`, `shared/`, `features/`, lazy-loaded routes).
- (16 Nov) Lean scope: signals and services (`rxResource`, `computed`, `linkedSignal`); unit tests with Vitest.
- French / English at runtime (ngx-translate); dates and amounts formatted by language.

**Decided — security in the browser**
- Authorization code + PKCE, login required, tokens in memory, token sent only to `/api/`, logout after 15 minutes of inactivity.
- Same origin through a proxy (`ng serve`, then nginx): no CORS configuration in the back end.
- The UI hides what roles do not allow and guards protect advisor pages; the back end remains the security.

**Decided — API contract**
- (13 Nov) Clients generated from the OpenAPI contracts (openapi-generator, one per service): the contract is the single source of truth. Fixed on the way: springdoc advertised `*/*`, so responses were read as `Blob` (`default-produces-media-type: application/json`); `@Tag` belongs on the controller class.
- Server-side pagination and sort with a stable tie-breaker; search "contains, case-insensitive" (17 Nov, back end changed accordingly).

**Decided — features (18–27 Nov)**
- Customer list and search; create and edit with the same form (`400` / `409` handled); detail page with admin actions and confirmation.
- Accounts: open (with `503` explained when onboarding is down), status change. KYC card: `404` means "not created yet", only allowed transitions offered.
- Documents (27 Nov): download streamed by the service (`GET /documents/{id}/content`), token checked on every access, audit log, storage never exposed; the browser receives a `Blob` (a plain link cannot carry the token). Upload `multipart`, 10 MB checked in the dialog and enforced by nginx, gateway and service; bucket created on first upload; JSON error bodies even on the binary endpoint.

**Decided — errors and delivery (29 Nov)**
- Global HTTP interceptor for technical errors (network, `403`, `5xx` → one message; `401` → login); screens handle business errors (`400`, `404`, `409`, `413`); a call can opt out with an `HttpContext` token.
- Runtime configuration (`/config.json`, generated by nginx from environment variables) instead of build-time `environment.ts`: one image for every environment.
- Multi-stage image: Node build, then non-root nginx (proxy `/api`, SPA fallback, long cache for hashed files, no cache for `index.html`); Compose service on port 8090; CI job for tests, build and image.

**Rejected**
- React: less common in banking back offices.
- Micro-frontends: useful for several teams, not one.
- NgRx for now: no state shared and changed across screens.
- Password grant (removed in OAuth 2.1); tokens in `localStorage` (readable by any script).
- `@angular/localize`: one build per language.
- Pre-signed download URL (first design): a bearer link usable by anyone until expiry, not revocable — wrong for identity documents.

**Limits**
- Fields are not declared required in the contracts, so they are all optional in TypeScript (`id!`).
- Tokens live in the browser; a BFF would keep them server-side.
- Issue found: the error interceptor injected `TranslateService` while translations were loading through `HttpClient` (circular dependency, no translations). Fixed by ignoring non-`/api` requests before injecting anything.

**To do**
- Playwright end-to-end tests, BFF, required fields in the contracts.

## 9. Documentation (1 December 2026)

**Decided**
- Architecture decision records, domain model, security, Kubernetes, frontend and known-issues documents merged into this single analysis log; the README covers architecture, system design and how to run the project.

## 10. Kubernetes removed (1 December 2026)

Problem: the local kind cluster reproduced Docker Compose with more configuration. It showed manifests and a Helm chart, but none of what Kubernetes is used for (rolling updates, self-healing, scaling, managed configuration and secrets, TLS, continuous deployment).

**Decided**
- Remove `infrastructure/kubernetes/` from `main`; the previous setup is kept in the Git tag `k8s-kind`.
- Reintroduce Kubernetes with the public cloud deployment (k3s on a VM), where it adds value: HTTPS, deployment from CI with immutable image tags and rollback, zero-downtime rollouts, autoscaling under load, Eureka replaced by Kubernetes Services.
- Keep the multi-architecture images and the liveness / readiness endpoints, useful for any container platform.

**Rejected**
- Keeping a local cluster that duplicates Compose: no visible benefit, more to maintain.

---

## Backlog

**Reliability**
- Transactional outbox for customer events (dual write)
- Dead-letter topic for poison messages
- Docker Compose health checks (`depends_on: condition: service_healthy`) instead of `restart: on-failure`

**Architecture and code**
- Replace OpenFeign with Spring HTTP interface clients (`@HttpExchange`, `RestClient`)
- ProblemDetail (RFC 9457) error responses with per-field validation errors
- Required fields in OpenAPI (`requiredMode = REQUIRED`); stable page serialization (`PagedModel`)
- Optimistic locking end to end (`version` in update requests, `409` on conflict)
- Document upload: check that the customer exists; document review workflow
- Virtual threads (`spring.threads.virtual.enabled`) on Java 25
- Remove dead code: unused `RestClientConfig`, `customer-service.url`, `CustomerService.getCustomers`, ignored Kafka consumer properties (KYC)

**Observability**
- Trace propagation through Kafka; provisioned Grafana; Loki logs linked to traces; gateway metrics

**Security**
- Client credentials for calls without a user; BFF for the frontend; rate limiting at the gateway
- Production setup: Keycloak with a database and HTTPS, real secrets management, no password grant

**Testing and quality**
- Playwright end-to-end tests in CI against Docker Compose
- Kafka integration test (Testcontainers); ArchUnit rules for the layering
- Coverage report and static analysis in CI

**Product**
- AI features (KYC document analysis, MCP server exposing the API to an agent), specs first
- Public cloud demo on Kubernetes (k3s, HTTPS, Helm, deployment from CI, rollout and autoscaling scenarios, no Eureka), demo video
