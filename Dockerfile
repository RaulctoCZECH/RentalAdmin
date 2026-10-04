# =============================================================================
# Multi-stage Dockerfile for Unified Full-Stack Production Deployment
# 1. Build Vite frontend SPA (dist/)
# 2. Build Fastify backend TypeScript (server/dist/)
# 3. Lean Node.js 20 runtime serving API and SPA static files
# =============================================================================

# ---- Stage 1: Build Frontend SPA ----
FROM node:20-alpine AS frontend-builder
WORKDIR /app
COPY package*.json ./
RUN npm ci 2>/dev/null || npm install
COPY . .
RUN npm run build

# ---- Stage 2: Build Backend TypeScript ----
FROM node:20-alpine AS backend-builder
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci 2>/dev/null || npm install
COPY server/ ./
RUN npm run build

# ---- Stage 3: Production Runtime ----
FROM node:20-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0

# Install production dependencies for server
COPY server/package*.json ./server/
RUN cd server && (npm ci --omit=dev 2>/dev/null || npm install --omit=dev)

# Copy built server assets
COPY --from=backend-builder /app/server/dist ./server/dist
COPY --from=backend-builder /app/server/drizzle ./server/drizzle

# Copy built frontend SPA assets (served by Fastify staticFiles from /app/dist)
COPY --from=frontend-builder /app/dist ./dist

EXPOSE 3001

WORKDIR /app/server
CMD ["node", "dist/index.js"]
