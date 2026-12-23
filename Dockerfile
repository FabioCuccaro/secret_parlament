FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8100 DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8100/healthz >/dev/null || exit 1
CMD ["node", "src/server/main.js"]
