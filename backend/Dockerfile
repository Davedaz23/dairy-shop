# Local development only. Render builds from source.
FROM node:22-slim
RUN apt-get update && apt-get install -y openssl
WORKDIR /app
COPY package*.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci
COPY . .
EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx watch src/server.ts"]
