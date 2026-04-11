# FairBook Lite Worker

This worker consumes booking jobs from Redis and finalizes bookings in
PostgreSQL.

## Responsibilities

- read booking jobs from the Redis queue key `fairbook:bookings`
- acquire a Redis lock per slot before processing
- load the reservation by booking id
- skip jobs for reservations that are not yet `payment_confirmed`
- move reservation status through `processing`
- decrement slot quota when capacity is available
- mark the reservation as `success` or `failed`
- periodically expire unpaid bookings whose related payment window has passed
- send a single booking confirmation email after a reservation reaches final `success`
- invalidate the slot list cache after a successful booking
- release the lock after processing completes
- retry temporary failures up to the configured retry limit

## Run

```bash
go run .
```

The worker loads values from the root `.env` file automatically when run
locally.

For the current demo phase, the recipient is a single email address from env
because the project does not yet store a per-user email field. Set
`BOOKING_CONFIRMATION_TO_EMAIL` to the inbox you want to use for booking
confirmation testing.

## Docker

The worker image is built with a multi-stage Dockerfile:

- compile the Go binary in a Go builder image
- copy the binary into a small Alpine runtime image

## Retry Controls

- `WORKER_MAX_RETRY_COUNT`
- `WORKER_RETRY_DELAY_SECONDS`
- `WORKER_SLOT_LOCK_TTL_SECONDS`
- `WORKER_PAYMENT_EXPIRY_CHECK_SECONDS`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD`
- `SMTP_FROM`
- `BOOKING_CONFIRMATION_TO_EMAIL`
