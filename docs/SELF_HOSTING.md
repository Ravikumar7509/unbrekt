# DepSense Enterprise: Self-Hosting Guide

DepSense can be deployed completely on-premise or within your private AWS/GCP/Azure VPC. Zero telemetry or schema data leaves your network boundary.

## Prerequisites
- Docker Engine >= 24.0.0
- Docker Compose >= 2.20.0

## Quickstart (Single Command)

1. Clone or copy your private DepSense deployment directory:
```bash
git clone https://github.com/depsense/depsense.git
cd depsense
```

2. Copy the configuration template:
```bash
cp .env.example.selfhosted .env
```

3. Launch DepSense:
```bash
docker compose up -d
```

4. Access the web dashboard at `http://localhost` and the API at `http://localhost:4000`.

## Architecture & Security
- **MongoDB**: Stores schema snapshots and drift records with local encryption.
- **API Service**: Scheduled surveillance engine running hourly/5-minute snapshot diffs.
- **Frontend Web**: High-performance dashboard with visual blast-radius graph and PR generator.
- **Data Retention**: All snapshots remain within your private MongoDB volume. Run `docker compose down -v` to purge all persistent data instantly.
