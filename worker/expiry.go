package main

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

type expiredBooking struct {
	BookingID string
	PaymentID string
}

func (w *Worker) runExpiryLoop(ctx context.Context) {
	interval := time.Duration(w.config.PaymentExpiryCheckSeconds) * time.Second
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	w.logger.Printf(
		"payment expiry sweep started: interval=%s",
		interval,
	)

	for {
		select {
		case <-ctx.Done():
			w.logger.Printf("payment expiry sweep stopped")
			return
		case <-ticker.C:
			expiredCount, expiredBookingIDs, err := w.expirePendingBookings(ctx)
			if err != nil {
				w.logger.Printf("payment expiry sweep failed: %v", err)
				continue
			}

			if expiredCount > 0 {
				w.logger.Printf(
					"expired unpaid bookings: count=%d booking_ids=%v",
					expiredCount,
					expiredBookingIDs,
				)
			}
		}
	}
}

func (w *Worker) expirePendingBookings(
	ctx context.Context,
) (int, []string, error) {
	expiredBookings := make([]expiredBooking, 0)

	err := withTransaction(ctx, w.db, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT r.id, p.id
			FROM reservations r
			INNER JOIN payments p ON p.booking_id = r.id
			WHERE r.status = 'pending_payment'
			  AND p.status = 'pending'
			  AND p.expired_at IS NOT NULL
			  AND p.expired_at <= NOW()
			FOR UPDATE OF r, p SKIP LOCKED
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var bookingID string
			var paymentID string

			if err := rows.Scan(&bookingID, &paymentID); err != nil {
				return err
			}

			expiredBookings = append(expiredBookings, expiredBooking{
				BookingID: bookingID,
				PaymentID: paymentID,
			})
		}

		if err := rows.Err(); err != nil {
			return err
		}

		for _, expiredBooking := range expiredBookings {
			if _, err := tx.Exec(ctx, `
				UPDATE payments
				SET status = 'expired', updated_at = NOW()
				WHERE id = $1
			`, expiredBooking.PaymentID); err != nil {
				return err
			}

			if _, err := tx.Exec(ctx, `
				UPDATE reservations
				SET status = 'expired', updated_at = NOW()
				WHERE id = $1
			`, expiredBooking.BookingID); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return 0, nil, nil
		}

		return 0, nil, err
	}

	expiredBookingIDs := make([]string, 0, len(expiredBookings))
	for _, expiredBooking := range expiredBookings {
		expiredBookingIDs = append(expiredBookingIDs, expiredBooking.BookingID)
	}

	return len(expiredBookings), expiredBookingIDs, nil
}
