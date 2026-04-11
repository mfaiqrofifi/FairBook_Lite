package main

type BookingJob struct {
	BookingID      string `json:"booking_id"`
	UserID         string `json:"user_id"`
	SlotID         string `json:"slot_id"`
	IdempotencyKey string `json:"idempotency_key"`
	RetryCount     int    `json:"retry_count"`
}
