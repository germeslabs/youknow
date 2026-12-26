# Build from the repository root, the worker needs shared/: docker build -f worker/Dockerfile .
FROM node:24-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json shared/
COPY worker/package.json worker/
RUN pnpm install --frozen-lockfile --filter @youknow/worker...
COPY shared shared
COPY worker worker
RUN pnpm --filter @youknow/worker build

FROM node:24-slim
LABEL project=youknow
ENV NODE_ENV=production
WORKDIR /worker
COPY --from=build /repo/worker/package.json ./
COPY --from=build /repo/worker/dist dist
# A new named volume takes over this owner, so the worker can write to it.
RUN install -d -o node -g node /data
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]
