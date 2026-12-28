FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

RUN npm run build

ENV NODE_ENV=production

EXPOSE 4173

CMD ["sh", "-c", "printf 'window.__ENV__ = { VITE_API_BASE_URL: \"%s\" };\\n' \"${VITE_API_BASE_URL:-http://localhost:8000}\" > dist/env.js && npm run start -- --port ${PORT:-4173}"]
