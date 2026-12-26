FROM oven/bun:1-alpine AS deps
WORKDIR /app
COPY bun.lock package.json ./
# Sem --omit=peer, o CLI do Prisma e o TypeScript viriam junto.
RUN bun install --frozen-lockfile --production --omit=peer
# O Prisma traz motores em WebAssembly de outros bancos e mapas de depuração; aqui só roda o motor nativo do MongoDB.
RUN find node_modules/@prisma/client/runtime \( -name "*wasm-base64*" -o -name "*.map" \) -delete


FROM oven/bun:1-alpine AS builder
WORKDIR /app
COPY bun.lock package.json ./
RUN bun install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
RUN bun run build


FROM oven/bun:1-alpine
WORKDIR /app

# ffmpeg corta e nivela as músicas da rádio; curl é usado na verificação de saúde da stack.
RUN apk add --no-cache curl ffmpeg

COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/dist ./dist
COPY src/docs ./src/docs
# Falas do locutor da rádio.
COPY assets ./assets

ENV NODE_ENV=production \
    PORT=8081

EXPOSE 8081
# O worker usa esta mesma imagem com "dist/src/worker-entry.js".
CMD ["bun", "dist/src/app.js"]
