# Imaginea de producție: API-ul Hono servește și aplicația web construită.
# Contextul de build este rădăcina depozitului:
#   docker build -f apps/api/Dockerfile .

FROM node:26-slim AS build
WORKDIR /repo
# Node 25+ nu mai include corepack; versiunea pnpm vine din package.json („packageManager”).
RUN npm install --global pnpm@12.29.0

# Manifestele întâi, pentru ca stratul cu dependențe să rămână în cache între build-uri.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/e2e/package.json apps/e2e/
RUN pnpm install --frozen-lockfile --filter "@terafolio/api..." --filter "@terafolio/web..."

COPY . .
RUN pnpm -F @terafolio/web build \
  && pnpm -F @terafolio/api build \
  && pnpm --filter @terafolio/api deploy --prod /out/api

FROM node:26-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    WEB_DIST=/app/web
WORKDIR /app/api
# Fișierele rămân ale lui root și sunt doar citite de utilizatorul neprivilegiat „node”.
COPY --from=build /out/api/package.json ./package.json
COPY --from=build /out/api/node_modules ./node_modules
COPY --from=build /out/api/dist ./dist
COPY --from=build /out/api/drizzle ./drizzle
COPY --from=build /repo/apps/web/dist /app/web
COPY --from=build /repo/scripts/monitor-availability.mjs ./monitor-availability.mjs
USER node
EXPOSE 8787
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/api/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
