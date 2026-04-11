# FairBook Lite

FairBook Lite is a lean backend portfolio project for exploring concurrency, consistency, and scalability in a distributed slot booking engine.

This repository is intentionally phase-based. Step 1 focuses only on repository initialization and project structure so the foundation stays clean and explainable before adding database design, booking flows, caching, queues, and workers in later steps.

## Project Structure

- `api/` - NestJS API service for the booking engine HTTP layer.
- `worker/` - Go worker service for future async processing.
- `db/` - SQL migrations and seed placeholders.
- `docs/` - Architecture notes, diagrams, and implementation decisions.

## Principles

- Lean scope with no frontend or authentication.
- Strong engineering fundamentals over feature breadth.
- Incremental delivery by phase.
- Simple, maintainable structure that is easy to explain in interviews and portfolio reviews.

## Step 1 Status

This step includes:

- monorepo folder structure
- NestJS app bootstrap in `api/`
- Go module bootstrap in `worker/`
- placeholder database and docs directories
- root environment example
- root Docker Compose skeleton

No business logic has been added yet.

## Getting Started

### API

```bash
cd api
npm run start:dev
```

### Worker

```bash
cd worker
go run main.go
```

## Notes

- PostgreSQL and Redis are represented as placeholders in the root config for later phases.
- Docker Compose is intentionally minimal at this stage and is not fully wired for runtime workflows yet.
