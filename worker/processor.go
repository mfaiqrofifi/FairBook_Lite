package main

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

func (w *Worker) processBooking(ctx context.Context, job BookingJob) error {
	bookingID := normalizeBookingID(job.BookingID)
	if bookingID == "" {
		return newPermanentError("booking_id is empty")
	}

	var outcome string
	var successfulBooking *BookingSuccessEmail

	err := withTransaction(ctx, w.db, func(tx pgx.Tx) error {
		var status string
		var slotID string

		err := tx.QueryRow(ctx, `
			SELECT status, slot_id
			FROM reservations
			WHERE id = $1
			FOR UPDATE
		`, bookingID).Scan(&status, &slotID)
		if err != nil {
			if err == pgx.ErrNoRows {
				return newPermanentError("reservation not found for booking_id=%s", bookingID)
			}

			return newRetryableError("failed to load reservation: %v", err)
		}

		if status != "payment_confirmed" {
			return newPermanentError(
				"invalid booking state for booking_id=%s status=%s",
				bookingID,
				status,
			)
		}

		if _, err := tx.Exec(ctx, `
			UPDATE reservations
			SET status = 'processing', updated_at = NOW()
			WHERE id = $1
		`, bookingID); err != nil {
			return newRetryableError("failed to move booking to processing: %v", err)
		}

		var remainingQuota int
		var slotName string
		err = tx.QueryRow(ctx, `
			SELECT remaining_quota, name
			FROM slots
			WHERE id = $1
			FOR UPDATE
		`, slotID).Scan(&remainingQuota, &slotName)
		if err != nil {
			if err == pgx.ErrNoRows {
				outcome = "failed"
				_, updateErr := tx.Exec(ctx, `
					UPDATE reservations
					SET status = 'failed', updated_at = NOW()
					WHERE id = $1
				`, bookingID)
				return updateErr
			}

			return newRetryableError("failed to load slot: %v", err)
		}

		if remainingQuota <= 0 {
			outcome = "failed"
			_, err = tx.Exec(ctx, `
				UPDATE reservations
				SET status = 'failed', updated_at = NOW()
				WHERE id = $1
			`, bookingID)
			return err
		}

		if _, err := tx.Exec(ctx, `
			UPDATE slots
			SET remaining_quota = remaining_quota - 1, updated_at = NOW()
			WHERE id = $1
		`, slotID); err != nil {
			return newRetryableError("failed to decrement slot quota: %v", err)
		}

		outcome = "success"
		_, err = tx.Exec(ctx, `
			UPDATE reservations
			SET status = 'success', updated_at = NOW()
			WHERE id = $1
		`, bookingID)
		if err != nil {
			return newRetryableError("failed to mark booking success: %v", err)
		}

		successfulBooking = &BookingSuccessEmail{
			BookingID: bookingID,
			UserID:    job.UserID,
			SlotID:    slotID,
			SlotName:  slotName,
			Status:    "success",
			Recipient: w.config.BookingConfirmationToEmail,
		}

		return nil
	})
	if err != nil {
		return err
	}

	switch outcome {
	case "success":
		w.logger.Printf("booking completed successfully: booking_id=%s", bookingID)
		w.invalidateSlotsCache(ctx)
		w.sendBookingSuccessEmail(ctx, successfulBooking)
	case "failed":
		w.logger.Printf("booking marked as failed: booking_id=%s", bookingID)
	default:
		w.logger.Printf("booking skipped without changes: booking_id=%s", bookingID)
	}

	return nil
}

func (w *Worker) sendBookingSuccessEmail(
	ctx context.Context,
	booking *BookingSuccessEmail,
) {
	if booking == nil {
		return
	}

	if !w.email.Enabled() {
		w.logger.Printf(
			"booking success email skipped because smtp config is incomplete: booking_id=%s",
			booking.BookingID,
		)
		return
	}

	emailCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	if err := w.email.SendBookingSuccessEmail(emailCtx, *booking); err != nil {
		w.logger.Printf(
			"failed to send booking success email: booking_id=%s recipient=%s err=%v",
			booking.BookingID,
			booking.Recipient,
			err,
		)
		return
	}

	w.logger.Printf(
		"sent booking success email: booking_id=%s recipient=%s",
		booking.BookingID,
		booking.Recipient,
	)
}

func (w *Worker) markBookingFailed(ctx context.Context, bookingID string, reason string) error {
	_, err := w.db.Exec(ctx, `
		UPDATE reservations
		SET status = 'failed', updated_at = NOW()
		WHERE id = $1 AND status IN ('payment_confirmed', 'processing')
	`, bookingID)
	if err != nil {
		return newRetryableError("failed to mark booking failed: %v", err)
	}

	w.logger.Printf("booking marked as failed: booking_id=%s reason=%s", bookingID, reason)
	return nil
}

func withTransaction(
	ctx context.Context,
	db DBTXBeginner,
	fn func(tx pgx.Tx) error,
) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}

	defer tx.Rollback(ctx)

	if err := fn(tx); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

type DBTXBeginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}
