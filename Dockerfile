# KwentaKo on a cloud host (Render, Railway, Fly.io, any VPS with Docker).
# The database lives in /data: mount a permanent disk there, or every deploy starts empty.
FROM node:24-slim
WORKDIR /app
COPY package.json server.js ebir-ref.json ./
COPY public ./public
ENV PORT=4620 KWENTAKO_DATA=/data KWENTAKO_SECURE=1 TZ=Asia/Manila NODE_ENV=production
VOLUME /data
EXPOSE 4620
# Runs as root: a mounted disk (Render, Railway) is owned by root, and the database must be writable.
CMD ["node", "server.js"]
