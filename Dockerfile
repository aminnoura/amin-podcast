# Build from the repository root: docker build -t amin-podcast .
FROM node:22-slim AS web
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY app/ ./
RUN npx expo export -p web

FROM debian:12-slim AS models
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY server/download_models.sh /
RUN /download_models.sh /models

FROM python:3.12-slim AS python
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake && rm -rf /var/lib/apt/lists/*
COPY server/requirements.txt /
# The image must not depend on the CPU of the machine that builds it.
ENV CMAKE_ARGS="-DGGML_NATIVE=OFF"
RUN pip install --no-cache-dir --prefix=/install -r /requirements.txt

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=python /install /usr/local
COPY --from=models /models /srv/models
COPY --from=web /app/dist /srv/web
COPY server/podcast /srv/podcast
WORKDIR /srv
ENV MODELS_DIR=/srv/models WEB_DIR=/srv/web DATA_DIR=/data PORT=8000 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8000
# One process: jobs and progress live in memory.
CMD ["sh", "-c", "exec uvicorn podcast.main:app --host 0.0.0.0 --port $PORT"]
