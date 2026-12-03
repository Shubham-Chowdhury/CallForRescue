FROM node:22-bookworm-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY fixtures/api/ /build/fixtures/api/
COPY data/ /build/data/
ENV VITE_API_BASE_URL=/api/v1 \
    VITE_DEFAULT_DATA_SOURCE_MODE=live
RUN npm run build

FROM python:3.12-slim-bookworm
WORKDIR /app
COPY contracts/python/ contracts/python/
COPY engines/ engines/
COPY backend/ backend/
COPY fixtures/api/ fixtures/api/
COPY data/ data/
COPY deployment/serve.py deployment/serve.py
COPY --from=frontend /build/frontend/dist frontend/dist/
RUN python -m pip install --no-cache-dir -e ./contracts/python -e ./engines -e ./backend

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TTS_ENVIRONMENT=hosted-simulation \
    TTS_SQLITE_DB_PATH=/tmp/callforrescue.db
USER 65532:65532
CMD ["sh", "-c", "exec python -m uvicorn deployment.serve:app --host 0.0.0.0 --port ${PORT:-10000}"]
