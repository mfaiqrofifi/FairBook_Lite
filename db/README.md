# Database Directory

This folder stores the database assets for FairBook Lite.

- `migrations/` stores SQL schema changes.
- `seeds/` stores seed data scripts.

## Contents

- `migrations/001_initial_schema.sql` creates the base tables for:
  - `slots`
  - `reservations`
  - `idempotency_keys`
- `migrations/002_payment_aware_bookings.sql` extends the booking domain with:
  - payment-aware reservation statuses
  - the `payments` table
  - payment tracking indexes and constraints
- `seeds/001_seed_slots.sql` inserts starter slot data for the next phase.

## How To Apply

For a fresh local database with Docker Compose:

```bash
docker compose up -d postgres
```

The PostgreSQL container mounts the schema and seed SQL into
`/docker-entrypoint-initdb.d`, so they are applied automatically the first time
the database volume is created.

If you need to recreate the database from scratch:

```bash
docker compose down -v
docker compose up -d postgres
```
