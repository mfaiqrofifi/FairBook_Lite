# Implementation Map

This document maps the main engineering topics in FairBook Lite to the exact
files where they are implemented.

## HTTP API

### Application bootstrap

- `api/src/main.ts` - boots the NestJS app
- `api/src/app.module.ts` - registers modules

### Database integration

- `api/src/database/database.module.ts` - TypeORM configuration and entity wiring
- `api/src/database/entities/slot.entity.ts` - slot table mapping
- `api/src/database/entities/reservation.entity.ts` - reservation table mapping
- `api/src/database/entities/idempotency-key.entity.ts` - idempotency table mapping
- `api/src/database/entities/payment.entity.ts` - payment table mapping

### Slot listing

- `api/src/slots/slots.module.ts`
- `api/src/slots/slots.controller.ts`
- `api/src/slots/slots.service.ts`

What happens there:

- checks Redis cache
- loads from PostgreSQL on cache miss
- writes slot list back into Redis with TTL

### Booking API

- `api/src/bookings/bookings.module.ts`
- `api/src/bookings/bookings.controller.ts`
- `api/src/bookings/bookings.service.ts`
- `api/src/bookings/dto/create-booking.dto.ts`

What happens there:

- validates request body
- applies rate limit by `user_id`
- checks or creates idempotency record
- creates a `pending_payment` reservation
- creates a related payment record
- returns the booking in a payment-awaiting state

### Redis integration

- `api/src/redis/redis.module.ts`
- `api/src/redis/redis.service.ts`

Redis is used there for:

- cache
- rate limiting
- queue push helper

### Queue integration

- `api/src/queue/queue.module.ts`
- `api/src/queue/queue.service.ts`
- `api/src/queue/booking-job.payload.ts`

What happens there:

- serialize a booking job
- push the job into `fairbook:bookings`

## Worker

### Startup and config

- `worker/main.go` - loads config and starts the worker loop
- `worker/config.go` - reads env configuration
- `worker/clients.go` - creates PostgreSQL and Redis clients

### Queue consumption

- `worker/worker.go`

What happens there:

- blocks on Redis queue
- parses the booking job
- acquires distributed lock
- runs booking processing
- handles retryable and permanent failure paths

### Booking processing

- `worker/processor.go`

What happens there:

- loads reservation by `booking_id`
- checks the reservation state
- loads slot row
- decrements `remaining_quota` if allowed
- updates reservation to `success` or `failed`
- invalidates slots cache after success

### Distributed lock

- `worker/lock.go`

What happens there:

- acquires `fairbook:lock:slot:<slot_id>` with TTL
- releases lock safely after processing

### Retry handling

- `worker/errors.go`
- `worker/worker.go`

What happens there:

- classify errors as retryable or permanent
- increment retry counters in Redis
- requeue temporary failures up to configured limit
- mark booking as failed after retry exhaustion

## Database

### Schema

- `db/migrations/001_initial_schema.sql`
- `db/migrations/002_payment_aware_bookings.sql`

Contains:

- `slots`
- `reservations`
- `idempotency_keys`
- `payments`
- indexes and constraints

### Seed data

- `db/seeds/001_seed_slots.sql`

Contains:

- starter slot rows for local testing and demos

## Docker

- `docker-compose.yml` - full local multi-service setup
- `api/Dockerfile` - API image build
- `worker/Dockerfile` - worker image build

## Best Walkthrough Order

If you want to explain the project quickly:

1. `README.md`
2. `api/src/bookings/bookings.service.ts`
3. `worker/worker.go`
4. `worker/processor.go`
5. `worker/lock.go`
6. `db/migrations/001_initial_schema.sql`
