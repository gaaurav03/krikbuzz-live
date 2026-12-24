# ---- build the React client ----
FROM node:22-slim AS client-build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --workspace client --include-workspace-root=false
COPY client client
RUN npm run build --workspace client

# ---- runtime: API + WebSocket + static client ----
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --workspace server --include-workspace-root=false && npm cache clean --force
COPY server server
COPY --from=client-build /app/client/dist client/dist
EXPOSE 4000
USER node
CMD ["node", "server/src/server.js"]
