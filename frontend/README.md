# Frontend

Angular 22 single-page application of bank-clients-management. Architecture, choices and roadmap: [docs/frontend.md](../docs/frontend.md).

```bash
npm install     # install dependencies
ng serve        # dev server on http://localhost:4200, /api proxied to the gateway (localhost:8088)
ng test         # unit tests (Vitest)
ng build        # production build into dist/
```

The back-end must be running (Docker Compose, profile `apps`): see the [main README](../README.md).

## Runtime configuration

The Keycloak URL is not compiled into the app: it is read from `/config.json` at startup.
`ng serve` uses [public/config.json](public/config.json); the Docker image generates it from environment variables, so the same image runs in every environment.

## Docker

The [Dockerfile](Dockerfile) builds the app with Node, then serves it with nginx (non-root, port 8080), which also proxies `/api` to the gateway ([nginx/default.conf.template](nginx/default.conf.template)).
With Docker Compose (profile `apps`), the app is on http://localhost:8090.

| Variable | Default | Purpose |
|---|---|---|
| `API_GATEWAY_URL` | `http://customer-api-gateway:8088` | Target of `/api` |
| `KEYCLOAK_URL` | `http://localhost:8180` | Keycloak as reached by the browser |
| `KEYCLOAK_REALM` | `bank` | Realm |
| `KEYCLOAK_CLIENT_ID` | `bank-frontend` | Public client (PKCE) |
