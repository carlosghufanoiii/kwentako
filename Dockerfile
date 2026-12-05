# KwentaKo on a cloud host (Render, Railway, Fly.io, any VPS with Docker).
# The database lives in /data: mount a permanent disk there, or every deploy starts empty.
FROM node:24-slim
WORKDIR /app
# Render's SSH and scp need this folder to exist (used to copy a backup off the disk, or a database onto it).
RUN mkdir -p /root/.ssh && chmod 0700 /root/.ssh
COPY package.json server.js ebir-ref.json ./
COPY public ./public
ENV PORT=10000 KWENTAKO_DATA=/data KWENTAKO_SECURE=1 TZ=Asia/Manila NODE_ENV=production
VOLUME /data
EXPOSE 10000
# Runs as root: a mounted disk (Render, Railway) is owned by root, and the database must be writable.
CMD ["node", "server.js"]
