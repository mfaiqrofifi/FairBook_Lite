# AGENTS.md

## Project
FairBook Lite – Distributed Slot Booking Engine

## Objective
Build a lean backend portfolio project that demonstrates strong engineering fundamentals:
- caching
- DB indexing
- Redis architecture
- queue
- distributed lock
- idempotency
- rate limiting
- retry mechanism
- async worker processing

## Scope rules
- No authentication
- No JWT
- No frontend
- No payment
- No notification
- Keep the project lean and explainable

## Architecture target
- `api/` for NestJS API
- `worker/` for Golang worker
- `db/` for migrations and seeds
- `docs/` for diagrams and design notes

## Coding style
- Prefer simple, maintainable structure
- Avoid overengineering in early steps
- Build incrementally by phase
- Do not implement future phases unless explicitly asked
- Document decisions briefly in README when relevant

## Phase discipline
Only work on the requested phase.
Current expected workflow:
1. Repository structure
2. Database setup
3. Slot listing
4. Sync booking
5. Redis cache
6. Rate limiting
7. Idempotency
8. Queue
9. Go worker
10. Distributed lock
11. Retry
12. Docker polish and docs