FROM node:24-bookworm-slim
WORKDIR /app
COPY core/ ./core/
COPY public/ ./public/
COPY data/ ./data/
COPY drizzle/ ./drizzle/
COPY standalone/ ./standalone/
RUN mkdir -p /data && chown node:node /data
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/data/twiggy.sqlite
USER node
EXPOSE 3000
CMD ["node", "standalone/server.mjs"]
