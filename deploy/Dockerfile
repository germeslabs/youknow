# The image of the site and of the backup container. The worker has its own, worker/Dockerfile.
FROM node:26-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"
COPY app/package.json app/
COPY shared/package.json shared/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
# The links in public/ become real files, because their targets do not get into the last stage.
RUN STANDALONE=1 pnpm build \
	&& cp -r app/.next/static app/.next/standalone/app/.next/static \
	&& rm -rf app/.next/standalone/app/public \
	&& cp -rL app/public app/.next/standalone/app/public

FROM node:26-slim
LABEL project=youknow
# Without HOSTNAME the server would listen on the name of the container, not on 127.0.0.1 that the health check asks.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /repo
COPY --from=build --chown=node:node /repo/app/.next/standalone ./
# New named volumes take over this owner and mode, so the containers can write to them.
RUN install -d -o node -g node /data && install -d -o node -g node -m 700 /backups
WORKDIR /repo/app
USER node
# The health endpoint still works if the preview links lose their targets in the Docker context.
RUN test -s public/prototype.html && test -s public/journey.html
CMD ["node", "server.js"]
