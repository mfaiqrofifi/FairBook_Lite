# Architecture Notes

This document explains the final architecture of FairBook Lite in a compact,
interview-friendly way.

## System Components

### API

The NestJS API accepts HTTP traffic and handles:

- slot listing
- booking request validation
- rate limiting
- idempotency lookup
- creation of `pending_payment` reservations
- creation of payment records

The API is intentionally lightweight. It does not perform final slot quota
mutation anymore. That responsibility belongs to the worker after payment has
been confirmed.

### Worker

The Go worker consumes booking jobs from Redis and performs the final booking
operation. It is responsible for:

- loading the reservation by booking id
- acquiring a per-slot Redis lock
- verifying reservation state
- checking remaining slot quota
- updating reservation status
- decrementing slot quota in PostgreSQL
- invalidating the slots cache
- retrying temporary failures

### PostgreSQL

PostgreSQL is the source of truth for:

- available slots
- reservation records
- idempotency records
- payment records

### Redis

Redis supports four different concerns:

- cache for `GET /slots`
- rate limiting for `POST /book`
- queue for async booking jobs
- distributed lock and retry counters for the worker

## Request Lifecycle

```text
Client
  |
  v
POST /book
  |
  +--> Redis rate limit check
  |
  +--> PostgreSQL idempotency check
  |
  +--> PostgreSQL insert reservation(status = pending_payment)
  |
  +--> PostgreSQL insert payment(status = pending)
  |
  +--> return pending_payment response

Worker
  |
  +--> Redis BRPOP booking job
  |
  +--> Redis lock by slot_id
  |
  +--> PostgreSQL transaction
        |
        +--> verify reservation is payment_confirmed
        +--> verify slot quota
        +--> decrement slot quota on success
        +--> mark reservation success or failed
  |
  +--> Redis DEL slots cache
```

## Why This Design Works

### API stays responsive

The request path does only the minimum necessary work:

- validate
- persist intent
- respond

That makes the API easier to scale and keeps latency low.

### State changes stay explicit

Reservation states communicate progress clearly:

- `pending_payment`
- `payment_confirmed`
- `processing`
- `success`
- `expired`
- `failed`

This makes the system easier to reason about during debugging and interview
discussion.

### Overbooking risk is reduced

The design combines:

- a Redis lock per slot
- a PostgreSQL transaction for final booking updates

That gives a simple but strong concurrency story for a portfolio project.

## Code Landmarks

### API

- `api/src/bookings/bookings.service.ts` - booking orchestration in the API
- `api/src/slots/slots.service.ts` - slot listing and cache behavior
- `api/src/database/entities/payment.entity.ts` - payment record mapping
- `api/src/redis/redis.service.ts` - Redis helper operations

### Worker

- `worker/worker.go` - queue consumption loop
- `worker/processor.go` - booking transaction logic
- `worker/lock.go` - distributed lock acquire and release
- `worker/errors.go` - retryable vs permanent error classification

### Database

- `db/migrations/001_initial_schema.sql` - initial schema
- `db/migrations/002_payment_aware_bookings.sql` - payment-aware booking schema
- `db/seeds/001_seed_slots.sql` - starter slot data
