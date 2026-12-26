# One image for both containers: the web app and the worker differ only in the command, see compose.yaml.
FROM node:24-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY app/package.json app/
COPY shared/package.json shared/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base
LABEL project=youknow
ENV NODE_ENV=production
RUN pnpm install --prod --frozen-lockfile && rm -rf /root/.cache /root/.local/share/pnpm
COPY . .
COPY --from=build --chown=node:node /repo/app/.next app/.next
# New named volumes take over this owner and mode, so the containers can write to them.
RUN install -d -o node -g node /data && install -d -o node -g node -m 700 /backups
WORKDIR /repo/app
USER node
CMD ["node", "node_modules/next/dist/bin/next", "start", "--port", "3000"]
