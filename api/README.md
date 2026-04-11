# FairBook Lite API

This directory contains the NestJS API service for FairBook Lite.

Step 11 keeps the existing API behavior but packages it cleanly for Docker
Compose-based local development.

## Scripts

```bash
npm run start
npm run start:dev
npm run build
npm run test
```

## Database

The API uses:

- `@nestjs/config` for environment-driven configuration
- `@nestjs/typeorm` for PostgreSQL integration
- `ioredis` for slot list caching
- a simple Redis list queue for booking job enqueueing
- explicit SQL migrations under the repository-level `db/` directory

TypeORM runs with `synchronize: false` so the schema stays controlled by SQL
migrations instead of implicit runtime changes.

## Docker

The API image is built with a small multi-stage Dockerfile:

- build the NestJS app
- install production dependencies only in the final image
- run with `node dist/main.js`

## Endpoint

```bash
GET /slots
POST /book
GET /booking/:id
```

Slots cache behavior:

- Cache key: `fairbook:slots:list`
- On cache hit: return the slot list from Redis
- On cache miss: load slots from PostgreSQL, store them in Redis with TTL, and return them
- After a successful booking: delete the slot list cache so the next `GET /slots` reads fresh quota data

Booking protection behavior:

- Rate limiting uses Redis counters keyed by `user_id`
- Idempotency uses the `idempotency_keys` PostgreSQL table
- A duplicate completed request with the same `idempotency_key` returns the previously stored booking response
- A duplicate in-flight request with the same `idempotency_key` returns a conflict response

Payment-aware booking behavior:

- `POST /book` creates a reservation with status `pending_payment`
- the API also creates a related payment record with provider, amount, URL, and expiry
- `GET /booking/:id` can be used to poll the reservation status
- the Go worker is now expected to process bookings only after they reach `payment_confirmed`
- slot quota is decremented by the worker only after payment-aware processing succeeds

Example response:

```json
{
  "data": [
    {
      "id": "1",
      "name": "Morning Batch",
      "quota": 10,
      "remaining_quota": 10
    }
  ]
}
```

Booking request example:

```json
{
  "user_id": "user-123",
  "slot_id": "1",
  "idempotency_key": "unique-key-abc"
}
```

Booking response example:

```json
{
  "data": {
    "id": "1",
    "user_id": "user-123",
    "slot_id": "1",
        "status": "pending_payment",
        "created_at": "2026-04-11T00:00:00.000Z"
      }
}
```
