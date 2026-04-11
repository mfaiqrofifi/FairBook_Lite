CREATE TABLE IF NOT EXISTS slots (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    quota INTEGER NOT NULL CHECK (quota > 0),
    remaining_quota INTEGER NOT NULL CHECK (
        remaining_quota >= 0 AND remaining_quota <= quota
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
    id BIGSERIAL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    slot_id BIGINT NOT NULL REFERENCES slots(id) ON DELETE RESTRICT,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    key VARCHAR(128) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    slot_id BIGINT NOT NULL REFERENCES slots(id) ON DELETE RESTRICT,
    status VARCHAR(32) NOT NULL DEFAULT 'started',
    response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reservations_slot_id
    ON reservations(slot_id);

CREATE INDEX IF NOT EXISTS idx_reservations_user_id
    ON reservations(user_id);
