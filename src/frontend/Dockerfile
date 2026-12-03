# Builds the dashboard and serves it with nginx, which also forwards /api/...
# to the webserver. See docs/INTEGRATION.md, "Option B: Docker".
#
#   docker build -t crime-frontend .
#   docker run --rm -p 8080:80 -e API_UPSTREAM=http://host.docker.internal:8000 crime-frontend
#
# Settings that start with VITE_ are baked into the JavaScript while building,
# so changing them means building the image again (pass them as --build-arg).

# ---- Stage 1: build the static files with Node.js ----
FROM --platform=$BUILDPLATFORM node:24-slim AS build
WORKDIR /app

# Install dependencies first: Docker caches this step until package*.json change.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG VITE_API_MODE=live
ARG VITE_BASEMAP=osm
ARG VITE_CARTO_API_KEY=
ARG VITE_REFRESH_SECONDS=300
ENV VITE_API_MODE=$VITE_API_MODE \
    VITE_BASEMAP=$VITE_BASEMAP \
    VITE_CARTO_API_KEY=$VITE_CARTO_API_KEY \
    VITE_REFRESH_SECONDS=$VITE_REFRESH_SECONDS
RUN npm run build

# ---- Stage 2: serve the files with nginx (the final, small image) ----
FROM nginx:stable-alpine
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

# Where the webserver is. Override with -e or in docker-compose.yml.
ENV API_UPSTREAM=http://webserver:8000
# Makes the nginx image fill in NGINX_LOCAL_RESOLVERS (Docker's DNS) in the template.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
EXPOSE 80
