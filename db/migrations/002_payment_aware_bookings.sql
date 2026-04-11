UPDATE reservations
SET status = 'payment_confirmed'
WHERE status = 'pending';

ALTER TABLE reservations
    ALTER COLUMN status DROP DEFAULT;

ALTER TABLE reservations
    ALTER COLUMN status SET DEFAULT 'pending_payment';

ALTER TABLE reservations
    DROP CONSTRAINT IF EXISTS chk_reservations_status;

ALTER TABLE reservations
    ADD CONSTRAINT chk_reservations_status CHECK (
        status IN (
            'pending_payment',
            'payment_confirmed',
            'processing',
            'success',
            'expired',
            'failed'
        )
    );

CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,
    booking_id BIGINT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
    provider VARCHAR(64) NOT NULL,
    external_transaction_id VARCHAR(128),
    amount BIGINT NOT NULL CHECK (amount >= 0),
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    payment_url TEXT,
    expired_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payments_booking_id UNIQUE (booking_id),
    CONSTRAINT uq_payments_external_transaction_id UNIQUE (external_transaction_id),
    CONSTRAINT chk_payments_status CHECK (
        status IN ('pending', 'confirmed', 'expired', 'failed')
    )
);

CREATE INDEX IF NOT EXISTS idx_payments_booking_id
    ON payments(booking_id);

CREATE INDEX IF NOT EXISTS idx_payments_status
    ON payments(status);
