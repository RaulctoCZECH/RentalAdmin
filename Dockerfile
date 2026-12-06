FROM node:22-alpine AS backend-builder
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

FROM node:22-alpine AS frontend-builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig*.json ./
COPY public ./public
COPY src ./src
COPY server/src/shared ./server/src/shared
COPY --from=backend-builder /app/server/node_modules/zod ./server/node_modules/zod
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3001 HOST=0.0.0.0
WORKDIR /app/server
RUN apk add --no-cache postgresql16-client zip unzip rclone && mkdir -p /var/lib/rental/backups /var/lib/rental/attachments && chown node:node /var/lib/rental/backups /var/lib/rental/attachments
COPY --chown=node:node server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node --from=backend-builder /app/server/dist ./dist
COPY --chown=node:node server/drizzle ./drizzle
COPY --chown=node:node server/ops ./ops
COPY --chown=node:node --from=frontend-builder /app/dist /app/dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
