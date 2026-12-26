# One image for the three Node services; choose with SERVICE=api|mcp-server|agent.
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN npm ci && npm run db:generate
ENV NODE_ENV=production SERVICE=api
USER node
CMD ["sh", "-c", "if [ \"$SERVICE\" = agent ]; then npm run start -w @twiggy/agent; else npm run start -w @twiggy/$SERVICE; fi"]
