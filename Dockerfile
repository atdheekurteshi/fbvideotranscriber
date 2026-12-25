# Build stage
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# AdSense ids are baked into the client bundle at build time (optional).
ARG VITE_ADSENSE_CLIENT=""
ARG VITE_ADSENSE_SLOT=""
# Upload-only launch (AdSense policy). Set both this and ENABLE_URL_IMPORT to true to re-enable links.
ARG VITE_ENABLE_URL_IMPORT=false
ENV VITE_ADSENSE_CLIENT=$VITE_ADSENSE_CLIENT VITE_ADSENSE_SLOT=$VITE_ADSENSE_SLOT VITE_ENABLE_URL_IMPORT=$VITE_ENABLE_URL_IMPORT
RUN npm run build && npm prune --omit=dev

# Runtime stage
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 ENABLE_URL_IMPORT=false
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 8080
CMD ["node", "dist/server.cjs"]
