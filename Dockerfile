# syntax=docker/dockerfile:1

# ---------- build ----------
FROM node:26-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- runtime ----------
FROM node:26-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Refresh OS packages in the final image (cached layers keep old ones otherwise).
RUN echo "os-refresh 2026-11-30" && apk upgrade --no-cache

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server

ENV PORT=3000
EXPOSE 3000

USER node
CMD ["node", "dist-server/index.js"]
