# syntax=docker/dockerfile:1

# ---- Build stage: compile the Angular application into static files ----
# The output (HTML, JS, CSS) is platform-independent: built once on the builder's native platform,
# without CPU emulation in a multi-platform build. Only the runtime stage is per platform.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app

# Dependencies first: this layer stays cached as long as the lock file does not change
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

COPY . .
RUN npx ng build

# ---- Runtime stage: nginx serves the files and proxies /api to the gateway (non-root) ----
FROM nginxinc/nginx-unprivileged:1.29-alpine

# Rendered at startup with the environment variables below (envsubst in the nginx entrypoint)
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html

ENV API_GATEWAY_URL=http://customer-api-gateway:8088 \
    KEYCLOAK_URL=http://localhost:8180 \
    KEYCLOAK_REALM=bank \
    KEYCLOAK_CLIENT_ID=bank-frontend

EXPOSE 8080
