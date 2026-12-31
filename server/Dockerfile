FROM node:24-alpine AS sdk
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY sdk/web sdk/web
RUN npm run build

FROM node:24-alpine AS build
WORKDIR /app/server
COPY server/package.json server/package-lock.json server/.npmrc ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY server .
COPY --from=sdk /app/dist /app/dist
ARG VITE_GIT_COMMIT
RUN npm run build

# The build has every dependency bundled in except @opentelemetry/api, which SvelteKit always keeps
# external, so all it needs is that and Node itself.
FROM alpine:3.25
RUN apk add --no-cache libstdc++ \
	&& adduser -D -u 1000 errata \
	&& mkdir /data && chown errata /data \
	&& printf '#!/bin/sh\nexec node /app/errata.js "$@"\n' > /usr/local/bin/errata \
	&& chmod +x /usr/local/bin/errata
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/server/build /app
COPY --from=build /app/server/node_modules/@opentelemetry/api /app/node_modules/@opentelemetry/api
# data_dir is ./data by default, next to the config file, so this puts it in /data.
ENV NODE_ENV=production ERRATA_CONFIG=/errata.toml
USER errata
VOLUME /data
EXPOSE 3000
ENTRYPOINT ["errata"]
CMD ["serve"]
