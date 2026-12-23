# One image: the API (run by tsx, inside the one Node process) plus the built web app in web/dist.
FROM node:24.21.0-bookworm-slim AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:24.21.0-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY src ./src
COPY migrations ./migrations
COPY --from=web /app/web/dist ./web/dist
USER node
EXPOSE 3000
CMD ["node", "--import", "tsx", "src/main.ts"]
