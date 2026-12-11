# FairBook Lite

> **Portfolio overview**
>
> A concurrency-aware booking and payment workflow designed to protect limited slot inventory against overlapping requests, duplicate payment callbacks, and retry scenarios using asynchronous processing and distributed coordination.
>
> **Tech stack:** Go · NestJS · TypeScript · PostgreSQL · Redis · Midtrans
>
> **Engineering focus:** Concurrency and payment consistency


FairBook Lite is a lean backend portfolio project that demonstrates how to
design a slot booking system that stays safe under concurrency while remaining
small enough to explain clearly in an interview.

The project started as a simple slot booking engine and then evolved into a
payment-aware asynchronous workflow. Today it shows a full backend pipeline:

- PostgreSQL as the system of record
- Redis for cache, rate limiting, queueing, locking, and retry metadata
- NestJS as the HTTP/API layer
- Go as the async booking worker
- Midtrans Snap sandbox for payment transaction creation
- Gmail SMTP for final booking confirmation email

The result is intentionally backend-heavy. There is no frontend and no user
authentication flow. The goal is to showcase engineering fundamentals rather
than product breadth.

## Project Overview

Clients can list slots, create a booking request, pay for that booking, and
poll booking status. The API responds quickly by creating a booking in
`pending_payment` state and generating a Midtrans payment transaction. The
booking is only finalized later, after a valid Midtrans callback confirms the
payment and the Go worker safely processes the booking against the slot quota.

This separation lets the system stay responsive at the HTTP layer while still
protecting quota consistency during concurrent activity.

## Problem Statement

Booking systems look simple until multiple requests happen at the same time.
Once payment is involved, the complexity grows further:

- duplicate client requests can create duplicate bookings
- repeated payment callbacks can cause double processing
- two workers can race on the same slot quota
- cached slot data can become stale after a booking succeeds
- unpaid bookings can stay stuck forever if expiry is ignored
- a payment may succeed, but final booking work may still need safe async
  processing

FairBook Lite is built to address those concerns in a compact and explainable
architecture.

## Architecture Overview

```text
                                   +----------------------+
                                   |   Client / Postman   |
                                   +----------+-----------+
                                              |
                                              v
                                   +----------------------+
                                   |      NestJS API      |
                                   |----------------------|
                                   | GET /slots           |
                                   | POST /book           |
                                   | GET /booking/:id     |
                                   | POST /payments/...   |
                                   +----+--------+--------+
                                        |        |
                       cache/rate/queue |        | source of truth
                                        |        |
                                        v        v
                              +----------------+ +------------------+
                              |     Redis      | |    PostgreSQL    |
                              |----------------| |------------------|
                              | slots cache    | | slots            |
                              | rate limit     | | reservations     |
                              | booking queue  | | payments         |
                              | slot lock      | | idempotency_keys |
                              | retry counters | +---------+--------+
                              +--------+-------+           ^
                                       |                   |
                                       v                   |
                              +--------------------+       |
                              |      Go Worker     |-------+
                              |--------------------|
                              | queue consumer     |
                              | payment expiry job |
                              | slot lock          |
                              | transaction        |
                              | quota update       |
                              | send SMTP email    |
                              +--------------------+
                                        ^
                                        |
                                        |
                              +----------------------+
                              | Midtrans Sandbox API |
                              +----------------------+
```

## End-To-End Flow

```text
1. Client calls GET /slots
2. API returns Redis cache hit or loads slots from PostgreSQL on cache miss

3. Client calls POST /book
4. API applies Redis rate limiting using user_id
5. API checks PostgreSQL idempotency_keys
6. API creates reservation with status pending_payment
7. API creates payment row with status pending
8. API calls Midtrans Snap to create payment transaction
9. API stores payment token, payment URL, and payment expiry
10. API returns booking + payment info immediately

11. User completes payment on Midtrans sandbox page
12. Midtrans sends callback to POST /payments/midtrans-callback
13. API verifies callback signature
14. API updates payment to confirmed and booking to payment_confirmed
15. API enqueues booking finalization job to Redis

16. Go worker consumes booking job from Redis
17. Worker acquires fairbook:lock:slot:<slot_id>
18. Worker opens PostgreSQL transaction
19. Worker verifies booking is payment_confirmed
20. Worker locks reservation and slot rows
21. Worker decrements slot remaining_quota if quota is available
22. Worker updates booking to success or failed
23. Worker invalidates fairbook:slots:list cache
24. Worker sends booking confirmation email through Gmail SMTP

25. If payment is never completed, the worker expiry sweep marks the payment
    and booking as expired after the payment deadline
```

## Booking And Payment States

### Reservation states

- `pending_payment`: booking created, waiting for payment
- `payment_confirmed`: Midtrans callback verified and payment accepted
- `processing`: worker is finalizing the booking
- `success`: quota updated and booking finalized
- `expired`: payment window ended without successful payment
- `failed`: permanent failure such as quota exhausted or invalid slot/state

### Payment states

- `pending`: payment transaction created, waiting for settlement
- `confirmed`: successful Midtrans callback received
- `expired`: payment window ended
- `failed`: payment was cancelled, denied, or failed

### State transition summary

```text
Booking:
pending_payment -> payment_confirmed -> processing -> success
pending_payment -> expired
payment_confirmed -> processing -> failed
pending_payment -> failed (only for explicit payment failure cases)

Payment:
pending -> confirmed
pending -> expired
pending -> failed
```

## Tech Stack

- API: NestJS, TypeScript, TypeORM
- Worker: Go
- Database: PostgreSQL
- Cache / coordination: Redis
- Payment gateway: Midtrans Snap sandbox
- Email delivery: Gmail SMTP
- Local orchestration: Docker Compose
- Schema management: SQL migrations + SQL seed files

## Core Engineering Features

- slot listing with Redis cache
- PostgreSQL schema with explicit migrations and useful indexes
- Redis rate limiting on `POST /book`
- PostgreSQL-backed idempotency protection
- payment-aware booking model
- Midtrans sandbox transaction creation
- Midtrans callback verification with signature check
- async booking finalization through Redis queue + Go worker
- Redis distributed lock per slot
- retry handling for temporary worker failures
- expiry sweep for unpaid bookings
- confirmation email after final booking success

## Data Model

The schema stays intentionally small but is strong enough for realistic backend
discussion.

### `slots`

- `id`
- `name`
- `quota`
- `remaining_quota`
- `created_at`
- `updated_at`

Purpose:
- the inventory table for available booking capacity

### `reservations`

- `id`
- `user_id`
- `slot_id`
- `status`
- `created_at`
- `updated_at`

Purpose:
- the main booking table
- stores the lifecycle of each booking request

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

Purpose:
- stores payment transaction metadata linked one-to-one with a booking

### `idempotency_keys`

- `key`
- `user_id`
- `slot_id`
- `status`
- `response`
- `created_at`

Purpose:
- stores previously completed booking results to prevent duplicate creation

### Indexes

- `slots.id`
- `reservations.slot_id`
- `reservations.user_id`
- unique `idempotency_keys.key`
- `payments.booking_id`
- `payments.status`

## Redis Usage

Redis is used for five different concerns in the same system.

### 1. Cache

- key: `fairbook:slots:list`
- purpose: cache slot listing responses
- write path: API caches slots on miss
- invalidation path: worker deletes the key after successful booking

### 2. Rate limiting

- key pattern: `fairbook:rate_limit:bookings:<user_id>`
- purpose: protect `POST /book` from repeated spam requests
- approach: request counter with TTL

### 3. Queue

- key: `fairbook:bookings`
- purpose: decouple HTTP request handling from booking finalization
- producer: API
- consumer: Go worker

### 4. Distributed lock

- key pattern: `fairbook:lock:slot:<slot_id>`
- purpose: ensure only one worker can finalize a specific slot at a time
- protection: lock TTL avoids permanent deadlock if a worker crashes

### 5. Retry metadata

- key pattern: `fairbook:retry:booking:<booking_id>`
- purpose: track retry attempts for temporary worker failures

## API Contracts

All API responses use a consistent top-level `data` wrapper for successful
responses.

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
    },
    {
      "id": "3",
      "name": "Evening Batch",
      "quota": 20,
      "remaining_quota": 19
    }
  ]
}
```

### `POST /book`

Creates a booking and payment transaction.

Example request:

```json
{
  "user_id": "user-123",
  "slot_id": "1",
  "idempotency_key": "book-user-123-slot-1-001"
}
```

Example response right after booking creation:

```json
{
  "data": {
    "id": "1001",
    "user_id": "user-123",
    "slot_id": "1",
    "status": "pending_payment",
    "created_at": "2026-04-11T12:22:03.260Z",
    "payment": {
      "id": "1001",
      "provider": "midtrans_snap",
      "amount": "10000",
      "status": "pending",
      "payment_token": "d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "payment_url": "https://app.sandbox.midtrans.com/snap/v4/redirection/d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "expired_at": "2026-04-11T12:37:03.272Z"
    }
  }
}
```

Common failure examples:

Rate limit exceeded:

```json
{
  "statusCode": 429,
  "message": "Booking rate limit exceeded. Try again in 60 seconds."
}
```

Same idempotency key still in progress:

```json
{
  "statusCode": 409,
  "message": "A booking request with the same idempotency_key is already being processed",
  "error": "Conflict"
}
```

### `GET /booking/:id`

Returns the latest booking snapshot including payment info.

Example response while waiting for payment:

```json
{
  "data": {
    "id": "1001",
    "user_id": "user-123",
    "slot_id": "1",
    "status": "pending_payment",
    "created_at": "2026-04-11T12:22:03.260Z",
    "payment": {
      "id": "1001",
      "provider": "midtrans_snap",
      "amount": "10000",
      "status": "pending",
      "payment_token": "d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "payment_url": "https://app.sandbox.midtrans.com/snap/v4/redirection/d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "expired_at": "2026-04-11T12:37:03.272Z"
    }
  }
}
```

Example response after payment callback but before final worker completion:

```json
{
  "data": {
    "id": "1001",
    "user_id": "user-123",
    "slot_id": "1",
    "status": "payment_confirmed",
    "created_at": "2026-04-11T12:22:03.260Z",
    "payment": {
      "id": "1001",
      "provider": "midtrans_snap",
      "amount": "10000",
      "status": "confirmed",
      "payment_token": "d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "payment_url": "https://app.sandbox.midtrans.com/snap/v4/redirection/d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "expired_at": "2026-04-11T12:37:03.272Z"
    }
  }
}
```

Example response after successful finalization:

```json
{
  "data": {
    "id": "1001",
    "user_id": "user-123",
    "slot_id": "1",
    "status": "success",
    "created_at": "2026-04-11T12:22:03.260Z",
    "payment": {
      "id": "1001",
      "provider": "midtrans_snap",
      "amount": "10000",
      "status": "confirmed",
      "payment_token": "d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "payment_url": "https://app.sandbox.midtrans.com/snap/v4/redirection/d7e5d805-1bff-4e02-bb39-a37b7bdbff68",
      "expired_at": "2026-04-11T12:37:03.272Z"
    }
  }
}
```

Example response for expired payment:

```json
{
  "data": {
    "id": "1002",
    "user_id": "user-expired",
    "slot_id": "2",
    "status": "expired",
    "created_at": "2026-04-11T12:40:00.000Z",
    "payment": {
      "id": "1002",
      "provider": "midtrans_snap",
      "amount": "10000",
      "status": "expired",
      "payment_token": "midtrans-token-expired-demo",
      "payment_url": "https://app.sandbox.midtrans.com/snap/v4/redirection/midtrans-token-expired-demo",
      "expired_at": "2026-04-11T12:55:00.000Z"
    }
  }
}
```

### `GET /payments/midtrans-callback`

Simple health check endpoint used to verify callback reachability.

Example response:

```json
{
  "data": {
    "success": true,
    "message": "Midtrans callback endpoint is reachable"
  }
}
```

### `POST /payments/midtrans-callback`

Receives Midtrans payment notifications.

Example callback payload:

```json
{
  "order_id": "booking-1001",
  "status_code": "200",
  "gross_amount": "10000.00",
  "signature_key": "generated-midtrans-signature",
  "transaction_status": "settlement",
  "transaction_id": "midtrans-transaction-id",
  "payment_type": "bank_transfer",
  "fraud_status": "accept"
}
```

Example response:

```json
{
  "data": {
    "success": true
  }
}
```

## Example Email Result

The worker sends the email only after the booking has reached final `success`
state, not just after payment confirmation.

Current demo behavior:

- recipient is controlled by `BOOKING_CONFIRMATION_TO_EMAIL`
- this keeps the project simple because there is no user profile or login table
- in a production system, this should come from a stored user email

Example email subject:

```text
FairBook Lite: Booking 1001 confirmed for Morning Batch
```

Example plain-text body:

```text
Hi,

Your FairBook Lite booking has been completed successfully.

Booking ID: 1001
User ID: user-123
Slot ID: 1
Slot Name: Morning Batch
Final Status: success
Payment: confirmed

Summary:
- Booking reference: 1001
- Reserved slot: Morning Batch (slot 1)
- Processing result: your booking has been finalized

This confirmation email is sent automatically after successful payment and safe async booking finalization.

Thanks,
FairBook Lite
```

Example HTML email sections:

- hero banner with `Booking Confirmed`
- success status badge
- booking summary card
- payment confirmation note

This is the HTML-based confirmation email currently generated by the Go worker.

### Email preview

![FairBook Lite booking confirmation email preview](docs/images/email-confirmation-preview.svg)

## Video Simulation

The repository also includes a recorded walkthrough of the main system flow.
This is useful for portfolio review when you want to show the booking lifecycle
without setting everything up live.

Animated preview:

![FairBook Lite simulation preview](docs/images/simulation-preview.gif)

Direct file:

- [Simulation video (MP4)](docs/videos/Screen%20Recording%202026-04-12%20083609.mp4)

## Request And Response Timeline

This timeline is useful during demos because it explains why the booking does
not jump directly from request to final success.

### Stage 1: slot browse

Client:
- calls `GET /slots`

System:
- reads Redis first
- if cache miss, loads PostgreSQL and caches the result

### Stage 2: booking created

Client:
- calls `POST /book`

System:
- enforces rate limit
- checks idempotency
- creates `pending_payment` booking
- creates `pending` payment
- creates Midtrans Snap transaction
- returns payment URL

### Stage 3: payment confirmed

Midtrans:
- calls `POST /payments/midtrans-callback`

System:
- verifies callback signature
- updates payment to `confirmed`
- updates booking to `payment_confirmed`
- enqueues Redis booking job

### Stage 4: booking finalized

Worker:
- consumes Redis job
- acquires slot lock
- checks quota in PostgreSQL transaction
- decrements quota
- marks booking `success`
- invalidates slot cache
- sends confirmation email

### Stage 5: expiry path

If the customer never pays:

- expiry sweep finds `pending_payment` booking with expired `pending` payment
- updates payment to `expired`
- updates booking to `expired`
- does not consume quota because success never happened

## Where Each Concern Lives In Code

This section is especially useful for interview walkthroughs.

### API layer

- app wiring: [api/src/app.module.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/app.module.ts)
- application entrypoint: [api/src/main.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/main.ts)
- database module: [api/src/database/database.module.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/database/database.module.ts)
- TypeORM config: [api/src/database/typeorm.config.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/database/typeorm.config.ts)

### Booking flow

- booking controller: [api/src/bookings/bookings.controller.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/bookings/bookings.controller.ts)
- booking service: [api/src/bookings/bookings.service.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/bookings/bookings.service.ts)
- booking DTOs: [api/src/bookings/dto/create-booking.dto.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/bookings/dto/create-booking.dto.ts)
- booking response DTO: [api/src/bookings/dto/booking-response.dto.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/bookings/dto/booking-response.dto.ts)

### Slot listing and caching

- slots controller: [api/src/slots/slots.controller.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/slots/slots.controller.ts)
- slots service: [api/src/slots/slots.service.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/slots/slots.service.ts)
- Redis module: [api/src/redis/redis.module.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/redis/redis.module.ts)
- Redis service: [api/src/redis/redis.service.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/redis/redis.service.ts)

### Payment creation and callback

- payments controller: [api/src/payments/payments.controller.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/payments/payments.controller.ts)
- payments service: [api/src/payments/payments.service.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/payments/payments.service.ts)
- Midtrans integration: [api/src/payments/midtrans.service.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/payments/midtrans.service.ts)
- callback DTO: [api/src/payments/dto/midtrans-callback.dto.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/payments/dto/midtrans-callback.dto.ts)

### Queue

- queue payload: [api/src/queue/booking-job.payload.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/queue/booking-job.payload.ts)
- queue service: [api/src/queue/queue.service.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/queue/queue.service.ts)

### Database entities

- slot entity: [api/src/database/entities/slot.entity.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/database/entities/slot.entity.ts)
- reservation entity: [api/src/database/entities/reservation.entity.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/database/entities/reservation.entity.ts)
- payment entity: [api/src/database/entities/payment.entity.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/database/entities/payment.entity.ts)
- idempotency entity: [api/src/database/entities/idempotency-key.entity.ts](/C:/Users/Faiq/BE%20Experience/Microservices/api/src/database/entities/idempotency-key.entity.ts)

### Worker

- worker startup: [worker/main.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/main.go)
- worker config: [worker/config.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/config.go)
- Redis consumer loop: [worker/worker.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/worker.go)
- booking processor: [worker/processor.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/processor.go)
- distributed lock: [worker/lock.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/lock.go)
- retry classification: [worker/errors.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/errors.go)
- payment expiry sweep: [worker/expiry.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/expiry.go)
- email sender: [worker/email.go](/C:/Users/Faiq/BE%20Experience/Microservices/worker/email.go)

### SQL

- initial schema: [db/migrations/001_initial_schema.sql](/C:/Users/Faiq/BE%20Experience/Microservices/db/migrations/001_initial_schema.sql)
- payment-aware migration: [db/migrations/002_payment_aware_bookings.sql](/C:/Users/Faiq/BE%20Experience/Microservices/db/migrations/002_payment_aware_bookings.sql)
- seed slots: [db/seeds/001_seed_slots.sql](/C:/Users/Faiq/BE%20Experience/Microservices/db/seeds/001_seed_slots.sql)

## Local Development

### Full Docker Compose

```bash
copy .env.example .env
docker compose up --build
```

If your local ports are already used, override them first:

```powershell
$env:API_PORT='3002'
$env:POSTGRES_PORT='55433'
$env:REDIS_PORT='6380'
docker compose up --build
```

### Hybrid mode: infrastructure in Docker, app processes locally

```bash
copy .env.example .env
docker compose up -d postgres redis
```

Run API:

```bash
cd api
npm install
npm run start
```

Run worker:

```bash
cd worker
go run .
```

## Important Environment Variables

### PostgreSQL

- `POSTGRES_HOST`
- `POSTGRES_PORT`
- `POSTGRES_DB`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`

### Redis

- `REDIS_HOST`
- `REDIS_PORT`
- `REDIS_PASSWORD`
- `SLOTS_CACHE_TTL_SECONDS`
- `SLOTS_LIST_CACHE_KEY`
- `BOOKINGS_RATE_LIMIT_MAX`
- `BOOKINGS_RATE_LIMIT_WINDOW_SECONDS`
- `BOOKINGS_QUEUE_NAME`

### Midtrans

- `MIDTRANS_SERVER_KEY`
- `MIDTRANS_CLIENT_KEY`
- `MIDTRANS_IS_PRODUCTION`

### Worker

- `WORKER_SLOT_LOCK_TTL_SECONDS`
- `WORKER_PAYMENT_EXPIRY_CHECK_SECONDS`
- `WORKER_MAX_RETRY_COUNT`
- `WORKER_RETRY_DELAY_SECONDS`

### Gmail SMTP

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD`
- `SMTP_FROM`
- `BOOKING_CONFIRMATION_TO_EMAIL`

## Demo Scenarios

### 1. Cache demonstration

1. Call `GET /slots` twice.
2. On first call, API loads PostgreSQL and writes Redis cache.
3. On second call, API serves Redis cache.
4. After a successful booking, worker invalidates the cache.

### 2. Idempotency demonstration

1. Send `POST /book` twice with the same `idempotency_key`.
2. The second request returns the same stored booking response.
3. No duplicate booking row is created.

### 3. Rate limiting demonstration

1. Send repeated `POST /book` requests with the same `user_id`.
2. After the configured threshold, API returns `429`.

### 4. Async finalization demonstration

1. Create a booking.
2. Observe `pending_payment`.
3. Complete payment.
4. Observe callback changing booking to `payment_confirmed`.
5. Observe worker moving booking to `success`.
6. Observe slot `remaining_quota` decrease.

### 5. Expiry demonstration

1. Create a booking and do not pay.
2. Wait until `expired_at` or force an expired payment in the database.
3. Observe booking and payment move to `expired`.
4. Observe slot quota unchanged.

### 6. Email demonstration

1. Configure SMTP variables.
2. Complete a booking successfully.
3. Observe worker log `sent booking success email`.
4. Check inbox for the confirmation email.

## Example Commands

### List slots

```powershell
Invoke-RestMethod -Uri "http://localhost:3000/slots" | ConvertTo-Json -Depth 8
```

### Create booking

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
  -Body $body | ConvertTo-Json -Depth 10
```

### Poll booking

```powershell
Invoke-RestMethod -Uri "http://localhost:3000/booking/1001" | ConvertTo-Json -Depth 10
```

### Watch worker logs

```bash
docker compose logs -f worker
```

### Inspect Redis cache

```bash
docker compose exec redis redis-cli GET fairbook:slots:list
docker compose exec redis redis-cli TTL fairbook:slots:list
```

## Engineering Tradeoffs

### Why a simple Redis queue?

The queue implementation is intentionally straightforward so the design stays
easy to explain. The goal is to demonstrate async processing, not to hide it
behind a large framework.

### Why payment confirmation does not directly finalize booking in the callback?

Because payment confirmation and quota mutation are two different concerns.
The callback only confirms payment and enqueues the safe async finalization
flow. That keeps the callback fast and preserves the same worker-based
concurrency protections.

### Why a distributed lock and a database transaction together?

The lock reduces concurrent processing on the same slot across workers. The
database transaction guarantees atomic state change once the worker begins the
critical section. The two layers solve different parts of the race-condition
problem.

### Why is email sent from the worker instead of the API?

Because the worker is the component that knows the booking has truly reached
final `success`. Sending the email earlier would risk notifying the user before
quota was actually committed.

### Why use env-based email recipient in this demo?

There is no authentication or user profile module in this portfolio project.
Using `BOOKING_CONFIRMATION_TO_EMAIL` keeps the system simple while still
demonstrating the notification flow.

## Supporting Docs

- [Database Notes](db/README.md)
- [Worker Notes](worker/README.md)
- [Architecture Notes](docs/architecture.md)
- [Implementation Map](docs/implementation-map.md)

## Current Status

FairBook Lite now demonstrates a complete backend workflow:

- cached slot listing
- rate-limited and idempotent booking creation
- payment-aware booking records
- Midtrans sandbox payment generation
- verified payment callback handling
- async booking finalization through Redis and Go worker
- per-slot distributed locking
- retry handling for temporary worker issues
- expiry handling for unpaid bookings
- email confirmation after final success

This makes it a strong portfolio project for discussing API design, consistency,
async workflows, payment safety, and operational thinking in one coherent
system.
