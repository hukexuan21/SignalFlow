FROM node:24-slim AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build
FROM python:3.14-slim
WORKDIR /app
COPY requirements.lock .
RUN pip install --no-cache-dir -r requirements.lock
COPY backend/ backend/
COPY integrations/ integrations/
COPY --from=web /web/dist-v03 frontend/dist-v03
ENV SF_DATA=/app/data
CMD ["python","-m","uvicorn","backend.app:app","--host","0.0.0.0","--port","8765","--no-access-log"]
