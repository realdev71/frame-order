FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src/ ./src/
COPY order.js ./
ENV OMP_THREAD_LIMIT=1
USER node
ENTRYPOINT ["node", "/app/order.js"]
