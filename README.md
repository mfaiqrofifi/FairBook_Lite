# FairBook Lite

FairBook Lite is a lean backend portfolio project that demonstrates how to
build a concurrency-aware slot booking system with a simple but production-minded
architecture.

The project intentionally focuses on engineering depth over product breadth.
There is no frontend, authentication, payment, or notification flow. Instead,
the system is designed to show practical backend concerns such as caching,
idempotency, rate limiting, asynchronous processing, distributed locking, retry
handling, and database consistency.

## Project Overview

FairBook Lite accepts booking requests for limited-capacity slots. Clients can
list available slots, submit a booking request, and poll booking status. The
API accepts the request quickly, stores a `pending_payment` reservation, and
creates a related payment record. A separate Go worker later finalizes the
booking in PostgreSQL only after payment has been confirmed.

This design keeps the HTTP layer responsive while making the booking pipeline
safe under concurrency.

## Problem Statement

Slot booking looks simple until multiple clients try to reserve the same slot at
the same time.

Without careful engineering, a booking system can easily suffer from:

- duplicate requests caused by retries or impatient clients
- overbooking when multiple workers update the same slot concurrently
- inconsistent quota state between reads and writes
- slow request handling if the API performs everything synchronously
- stale reads when cached slot data is not invalidated correctly

FairBook Lite is built to address those problems with a compact architecture
that is easy to explain in interviews.

## Architecture Overview

```text
                           +----------------------+
                           |      HTTP Client     |
                           +----------+-----------+
                                      |
                                      v
                           +----------------------+
                           |     NestJS API       |
                           |----------------------|
                           | GET /slots           |
                           | POST /book           |
                           | GET /booking/:id     |
                           +----+-----------+-----+
                                |           |
                  cache/rate    |           | SQL read/write
                  limit/queue   |           |
                                v           v
                      +----------------+  +------------------+
                      |     Redis      |  |    PostgreSQL    |
                      |----------------|  |------------------|
                      | slots cache    |  | slots            |
                      | rate limiter   |  | reservations     |
                      | booking queue  |  | idempotency_keys |
                      | slot locks     |  +---------+--------+
                      | retry counters |            ^
                      +--------+-------+            |
                               |                    |
                               v                    |
                      +--------------------+        |
                      |     Go Worker      |--------+
                      |--------------------|
                      | consume job        |
                      | acquire slot lock  |
                      | transaction        |
                      | update quota       |
                      | update booking     |
                      +--------------------+
```

## Tech Stack

- API: NestJS, TypeScript, TypeORM
- Worker: Go
- Database: PostgreSQL
- In-memory infrastructure: Redis
- Container orchestration: Docker Compose
- Schema management: SQL migrations and SQL seed scripts

## Project Structure

- `api/` - NestJS API service
- `worker/` - Go background worker
- `db/` - SQL migrations and seed data
- `docs/` - architecture notes and implementation map

## Core Features

- `GET /slots` returns slot data from PostgreSQL with Redis caching
- `POST /book` creates a `pending_payment` reservation plus a payment record
- `GET /booking/:id` allows polling booking status
- Redis-backed rate limiting protects booking requests per `user_id`
- PostgreSQL-backed idempotency prevents duplicate booking creation
- Redis queue decouples API request handling from final booking processing
- Go worker finalizes bookings asynchronously
- Redis distributed lock prevents concurrent processing for the same slot
- bounded retry handling covers temporary worker failures

## Data Model

The schema is intentionally small and interview-friendly.

### `slots`

- `id`
- `name`
- `quota`
- `remaining_quota`
- `created_at`
- `updated_at`

### `reservations`

- `id`
- `user_id`
- `slot_id`
- `status`
- `created_at`
- `updated_at`

### `idempotency_keys`

- `key`
- `user_id`
- `slot_id`
- `status`
- `response`
- `created_at`

### `payments`

- `id`
- `booking_id`
- `provider`
- `external_transaction_id`
- `amount`
- `status`
- `payment_url`
- `expired_at`
- `created_at`
- `updated_at`

Useful indexes are added for slot lookup, reservation lookup by user and slot,
and unique idempotency keys.

## API Endpoints

### `GET /slots`

Returns the current slot list.

Example response:

```json
{
  "data": [
    {
      "id": "1",
      "name": "Morning Batch",
      "quota": 10,
      "remaining_quota": 9
    },
    {
      "id": "2",
      "name": "Afternoon Batch",
      "quota": 15,
      "remaining_quota": 14
    }
  ]
}
```

### `POST /book`

Accepts a booking request and returns a payment-awaiting reservation
immediately.

Example request:

```json
{
  "user_id": "user-123",
  "slot_id": "1",
  "idempotency_key": "book-user-123-slot-1-001"
}
```

Example response:

```json
{
  "data": {
    "id": "15",
    "user_id": "user-123",
    "slot_id": "1",
    "status": "pending_payment",
    "created_at": "2026-04-11T04:46:25.972Z"
  }
}
```

### `GET /booking/:id`

Returns the current reservation state.

Example response after worker completion:

```json
{
  "data": {
    "id": "15",
    "user_id": "user-123",
    "slot_id": "1",
    "status": "success",
    "created_at": "2026-04-11T04:46:25.972Z"
  }
}
```

## Booking Flow

```text
1. Client sends POST /book with user_id, slot_id, and idempotency_key
2. API applies rate limiting using Redis
3. API checks idempotency_keys in PostgreSQL
4. API creates a reservation with status "pending_payment"
5. API creates a payment record with status "pending"
6. API returns the payment-awaiting reservation immediately
7. A later payment confirmation step will move the booking to "payment_confirmed"
8. Worker consumes the job from Redis after payment confirmation
9. Worker acquires fairbook:lock:slot:<slot_id>
10. Worker starts a database transaction
11. Worker verifies the reservation is "payment_confirmed"
12. Worker checks slot remaining_quota
13. Worker marks reservation as success or failed
14. Worker decrements slot remaining_quota on success
15. Worker invalidates the slots cache
16. Client polls GET /booking/:id to observe final status
```

## Redis Usage

Redis is used in four different ways, each with a separate concern:

### 1. Cache

- key: `fairbook:slots:list`
- purpose: reduce repeated database reads for `GET /slots`
- behavior: cache on miss, return on hit, invalidate after successful booking

### 2. Rate Limiting

- key pattern: `fairbook:rate_limit:bookings:<user_id>`
- purpose: protect `POST /book` from request bursts
- behavior: increment a short-lived counter per user

### 3. Queue

- key: `fairbook:bookings`
- purpose: hold booking jobs for async processing
- behavior: API pushes jobs, worker consumes jobs

### 4. Distributed Lock

- key pattern: `fairbook:lock:slot:<slot_id>`
- purpose: ensure only one worker processes a specific slot at a time
- behavior: worker acquires lock with TTL before booking logic

### 5. Retry Metadata

- key pattern: `fairbook:retry:booking:<booking_id>`
- purpose: track temporary retry attempts for a job
- behavior: worker increments retry count before requeueing

## Concurrency And Consistency Strategy

This project prevents overbooking with multiple layers working together.

### Database Transaction

The worker performs the quota update and reservation state transition inside a
single PostgreSQL transaction. That keeps the booking result and slot quota
consistent.

### Per-Slot Distributed Lock

Before processing a job, the worker acquires a Redis lock per slot. This
reduces the chance that two workers try to process bookings for the same slot
at the same time.

### Idempotency

The API stores and reuses the result for a given `idempotency_key`. If the same
request is sent again, the API returns the previous booking result instead of
creating a new reservation.

### Rate Limiting

The API limits request bursts per `user_id` so the system is protected from
basic spam and accidental flooding.

### Cache Invalidation

The worker deletes the slot list cache after a successful booking so later reads
see the updated `remaining_quota`.

## Where To Find The Implementation

This section is useful during portfolio walkthroughs because it maps each
engineering concern to its code location.

### NestJS API

- app wiring: `api/src/app.module.ts`
- database config: `api/src/database/database.module.ts`
- Redis client: `api/src/redis/redis.module.ts`
- Redis helper methods: `api/src/redis/redis.service.ts`
- slot endpoint: `api/src/slots/slots.controller.ts`
- slot business logic: `api/src/slots/slots.service.ts`
- bookings endpoint: `api/src/bookings/bookings.controller.ts`
- booking business logic: `api/src/bookings/bookings.service.ts`
- queue integration: `api/src/queue/queue.service.ts`

### Go Worker

- startup and dependency wiring: `worker/main.go`
- environment config: `worker/config.go`
- main worker loop: `worker/worker.go`
- job payload: `worker/booking_job.go`
- booking transaction logic: `worker/processor.go`
- Redis lock logic: `worker/lock.go`
- retryable vs permanent errors: `worker/errors.go`

### Database

- schema: `db/migrations/001_initial_schema.sql`
- seed data: `db/seeds/001_seed_slots.sql`

Additional documentation lives in:

- `docs/architecture.md`
- `docs/implementation-map.md`

## How To Run Locally

### Option 1: Full Docker Compose

```bash
copy .env.example .env
docker compose up --build
```

If local ports are already used, override them first:

```powershell
$env:API_PORT='3002'
$env:POSTGRES_PORT='55433'
$env:REDIS_PORT='6380'
docker compose up --build
```

### Option 2: API And Worker Locally, Infrastructure In Docker

From the repository root:

```bash
copy .env.example .env
docker compose up -d postgres redis
```

Then run the API:

```bash
cd api
npm install
npm run start
```

And run the worker:

```bash
cd worker
go run .
```

## How To Test Locally

### 1. Check Slots

```powershell
Invoke-RestMethod -Uri "http://localhost:3000/slots" | ConvertTo-Json -Depth 5
```

### 2. Create A Booking

```powershell
$body = @{
  user_id = "demo-user"
  slot_id = "1"
  idempotency_key = "demo-user-slot-1-001"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:3000/book" `
  -ContentType "application/json" `
  -Body $body | ConvertTo-Json -Depth 5
```

### 3. Poll Booking Status

```powershell
Invoke-RestMethod -Uri "http://localhost:3000/booking/1" | ConvertTo-Json -Depth 5
```

### 4. Watch Worker Logs

```bash
docker compose logs -f worker
```

### 5. Inspect Redis Cache

```bash
docker compose exec redis redis-cli GET fairbook:slots:list
docker compose exec redis redis-cli TTL fairbook:slots:list
```

## Example Behaviors To Demonstrate

### Cache Hit And Miss

- first `GET /slots`: API reads from PostgreSQL and stores Redis cache
- second `GET /slots`: API returns cached data
- after booking success: worker invalidates cache

### Idempotency

- send the same `POST /book` body twice with the same `idempotency_key`
- the second response returns the same reservation result
- no extra reservation is created

### Rate Limiting

- send multiple booking requests quickly with the same `user_id`
- after the configured threshold, API returns HTTP `429`

### Async Processing

- `POST /book` returns `pending_payment`
- worker later changes the same booking to `success` or `failed`
- `GET /booking/:id` shows the status transition

## Engineering Tradeoffs And Design Decisions

### Why A Redis List Queue Instead Of A Heavier Queue Framework

The goal of this project is clarity. A Redis list is enough to demonstrate queue
concepts without introducing extra abstraction too early.

### Why The API Does Not Finalize Bookings

Moving booking completion into a worker keeps the API responsive and makes the
system easier to scale horizontally later.

### Why SQL Migrations Instead Of ORM Synchronization

Explicit SQL is easier to review, safer for schema evolution, and more
professional for interview discussion.

### Why Redis And PostgreSQL Are Both Used

PostgreSQL is the source of truth. Redis handles fast coordination concerns:
cache, rate limiting, queueing, locking, and retry counters.

### Why This Is Strong From An Engineering Perspective

The project is intentionally small in scope, but it demonstrates several
real-world backend concerns in one coherent system:

- safe asynchronous processing
- consistency under concurrent load
- explicit cache invalidation
- duplicate request protection
- failure classification and retry behavior
- a clear separation between request handling and background execution

## Supporting Docs

- [Architecture Notes](docs/architecture.md)
- [Implementation Map](docs/implementation-map.md)
- [Database Notes](db/README.md)

## Current Status

This repository now represents the completed portfolio version of FairBook Lite
for local development and interview walkthroughs.
