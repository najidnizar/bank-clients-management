# Frontend architecture

A single-page application (SPA) for bank staff: advisors register customers, open accounts and upload documents; compliance officers review KYC cases; admins block or close customers and change account status. It calls the microservices through the API gateway.

## Stack

| Concern | Choice | Why |
|---|---|---|
| Framework | **Angular 22** (standalone components, signals, zoneless change detection, built-in control flow) | Widely used for enterprise / banking back-office applications; complete framework (routing, HTTP, forms, DI, testing) |
| Language | **TypeScript** (strict mode) | Imposed by Angular; type errors caught at compile time |
| UI components | **Angular Material** (Material 3 theme) | Official component library, accessible |
| Authentication | **keycloak-angular** + **keycloak-js** | OpenID Connect authorization code flow with **PKCE** against the existing Keycloak realm |
| Translations | **ngx-translate** | French / English, switched at runtime without reloading |
| State | **Signals + services** (`signal`, `computed`, `rxResource`) | Enough for this scope; a store (NgRx) would be added if several screens shared and changed the same data |
| API client | **Generated from the OpenAPI contracts** (`openapi-generator`, one client per service) | Contract-first: the back-end contract is the single source of truth |
| Unit tests | **Vitest** + Angular `TestBed` + `HttpTestingController` | Default test runner since Angular 21 |
| Delivery | **nginx** image (multi-stage Docker build), GitHub Actions | Static files served by a small, non-root web server |
| Tooling | Angular CLI, npm, Prettier | |

## Runtime architecture

```mermaid
flowchart LR
  B[Browser<br/>Angular SPA] -- "1. login (redirect, PKCE)" --> K[Keycloak<br/>realm bank, client bank-frontend]
  B -- "2. /config.json, app files, /api/... + Bearer token" --> N[nginx<br/>ng serve in development]
  N -- /api --> G[API gateway :8088]
  G --> S[Microservices]
```

- **Startup**: `main.ts` reads `/config.json` (Keycloak URL, realm, client), then starts Angular. The application starts with `login-required`: the user is redirected to Keycloak, then comes back with an authorization code that keycloak-js exchanges (with the PKCE verifier) for tokens. The password is never seen by the application; tokens are kept **in memory**.
- **API calls**: an HTTP interceptor adds `Authorization: Bearer <token>` **only to `/api/...` requests**, and refreshes the token first if it is about to expire.
- **Same origin, no CORS**: the browser only talks to the origin that served the application. `ng serve` proxies `/api` to the gateway (`proxy.conf.json`); in the container, nginx does the same.
- **Inactivity**: after 15 minutes without user activity, the user is logged out (banking requirement).
- **Authorization**: the UI hides what the user's roles do not allow (`ADVISOR`, `COMPLIANCE_OFFICER`, `ADMIN`) and route guards block the advisor-only pages, for convenience only. **The back-end enforces the rules** (`@PreAuthorize`, tested with 401 / 403).

## Screens

| Screen | Content | Roles |
|---|---|---|
| Home | Welcome, what the user's roles allow, API status | All |
| Customer list | Table with server-side pagination and sort, search by last name, status filter | All |
| Customer form | Create and edit (same form), validation, 400 / 409 errors | `ADVISOR` |
| Customer detail | Information; block / unblock / close with confirmation | All; actions `ADMIN` |
| KYC card | Case of the customer (status, risk); move it through its statuses | All; changes `COMPLIANCE_OFFICER` |
| Accounts card | Accounts with formatted amounts; open an account; change account status | All; open `ADVISOR`, status `ADMIN` |
| Documents card | List, download; upload a document with its type | All; upload `ADVISOR` |

## Code organization

```
frontend/
├── Dockerfile              Node build stage, then nginx runtime stage
├── nginx/                  nginx configuration template (proxy, /config.json, cache, SPA fallback)
├── openapi/                OpenAPI contracts of the services (input of the generator)
├── public/                 static files: config.json (development), i18n/en.json, i18n/fr.json
├── proxy.conf.json         dev server: /api -> http://localhost:8088 (gateway)
└── src/
    ├── main.ts             reads /config.json, then bootstrapApplication(App, createAppConfig(config))
    ├── testing/            test helpers (translations without HTTP)
    └── app/
        ├── app.config.ts   application-wide providers (Keycloak, HTTP + interceptors, router, translations, API clients)
        ├── app.routes.ts   routes, each screen lazy loaded, advisor pages behind roleGuard
        ├── app.ts|html     shell: top bar (navigation, user, roles, language, logout) + router outlet
        ├── api/            generated API clients (onboarding, account, kyc, document); not edited by hand
        ├── core/           cross-cutting code, used everywhere
        │   ├── auth/       AuthService (user, roles, login, logout), roleGuard
        │   ├── config/     AppConfig (runtime configuration)
        │   ├── http/       global error interceptor
        │   └── i18n/       LanguageService, translated page title and paginator
        ├── shared/         reusable components: status badge, confirmation dialog
        └── features/       one folder per business area, lazy loaded
            ├── home/
            └── customers/  list, form, detail, and the KYC, accounts and documents cards with their dialogs
```

Rules:
- **One application, split by feature** (a "modular monolith" on the front-end). Micro-frontends are useful when several teams deliver independently; with one team they only add cost.
- **`core/`** holds singletons (`providedIn: 'root'`); **`features/<area>/`** holds the screens of one business area, loaded on demand; **`shared/`** holds presentational components without business logic.
- Components never use keycloak-js directly: they go through **`AuthService`** (easy to fake in tests, library replaceable).
- The generated clients are regenerated with `npm run generate:api` after a contract change; a `@Tag` on each Spring controller gives the generated service its name.

## Error handling

| Error | Who handles it | What the user sees |
|---|---|---|
| Network (status 0), 403, 5xx | Global interceptor (`core/http/error.interceptor.ts`) | One message in a snackbar |
| 401 (session no longer valid) | Global interceptor | Redirect to the Keycloak login page |
| 400, 404, 409, 413 | The screen | A message in context (form field, dialog, card) |

A call can declare the statuses it explains itself with the `HANDLED_ERRORS` HTTP context token, so that the global message does not appear on top of its own: the open-account dialog explains a 503 (customer service down), the home page's API probe handles every error.

## Documents

- **Download through the service**: the browser calls `GET /api/v1/documents/{id}/content` with its token; the service checks the access, logs who downloaded what, and streams the file from MinIO. The storage is never exposed. The file arrives as a `Blob`, handed to the browser through a temporary object URL (a plain link could not carry the token).
- **Upload**: `multipart/form-data`; type and size (10 MB) checked in the dialog for immediate feedback, and enforced by the gateway and the service.

## Key decisions

| Decision | Alternative | Reason |
|---|---|---|
| Authorization code + PKCE, tokens in memory | Password grant; tokens in `localStorage` | The password grant is removed from OAuth 2.1; `localStorage` is readable by any script (XSS). A BFF (tokens kept server-side) would be the next step for a real bank. |
| `login-required` | `check-sso` with public pages | Internal tool: nothing is visible without login |
| Token only on `/api/...` | Token on every request | Never leak a token to another domain |
| Same-origin proxy | CORS configuration in the gateway | Simpler and safer; nothing to configure in the back-end |
| Runtime `config.json` | Build-time `environment.ts` | Build once, deploy anywhere: the same image runs in Compose and in the cloud |
| Signals + services | NgRx Store | No shared, frequently changed state across screens yet; less code to maintain |
| Generated API clients | Hand-written services | The contract stays the single source of truth; changes surface as compile errors |
| Document download streamed by the service | Pre-signed storage URL | A pre-signed URL is a bearer link that cannot be revoked; for identity documents, every access is checked and audited |
| Global interceptor for technical errors | Error handling in every screen | One consistent message; screens only explain business errors |
| ngx-translate (runtime) | `@angular/localize` (compile-time, one build per language) | Language switch without reload |
| `checkLoginIframe: false` | Session iframe | Relies on third-party cookies, blocked by modern browsers |

## Delivery

- **Image**: multi-stage `Dockerfile`. A Node stage runs `npm ci` and `ng build`; the runtime stage is **nginx (non-root, port 8080)** with only the built files.
- **nginx**: proxies `/api` to the gateway, serves `/config.json` built from environment variables (`API_GATEWAY_URL`, `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`), sends `index.html` for unknown paths (client-side routes), caches hashed JS / CSS files for a year and never caches `index.html`.
- **Docker Compose**: service `frontend` (profile `apps`) on http://localhost:8090.
- **CI**: a `frontend` job runs the unit tests and the production build; the image is built for amd64 and arm64 and published to GHCR from `main`.

## Running and testing

From `frontend/`, with the back-end running in Docker Compose (profile `apps`):

```bash
npm ci          # dependencies, exact versions from package-lock.json
ng serve        # http://localhost:4200 (users: advisor / compliance / admin, password = username)
ng test         # unit tests (Vitest)
ng build        # production build into dist/
npm run generate:api   # regenerate the API clients from openapi/*.json
```

The whole stack, frontend included: `docker compose --profile apps up -d --build` from `infrastructure/docker`, then http://localhost:8090.

## Next

- End-to-end tests with **Playwright**, in CI against Docker Compose
- KYC work queue for compliance officers, search as you type, filters in the URL
- ProblemDetail (RFC 9457) errors with per-field messages
- Accessibility audit (axe), ESLint
