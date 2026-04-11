package main

import (
	"context"
	"encoding/json"
	"log"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type Worker struct {
	config Config
	db     *pgxpool.Pool
	redis  *redis.Client
	email  *EmailSender
	logger *log.Logger
}

func NewWorker(
	config Config,
	db *pgxpool.Pool,
	redisClient *redis.Client,
	logger *log.Logger,
) *Worker {
	return &Worker{
		config: config,
		db:     db,
		redis:  redisClient,
		email:  NewEmailSender(config),
		logger: logger,
	}
}

func (w *Worker) Run(ctx context.Context) error {
	go w.runExpiryLoop(ctx)

	for {
		result, err := w.redis.BRPop(ctx, 0, w.config.QueueName).Result()
		if err != nil {
			w.logger.Printf("queue pop failed, retrying: %v", err)
			time.Sleep(time.Duration(w.config.WorkerRetryDelaySeconds) * time.Second)
			continue
		}

		if len(result) != 2 {
			w.logger.Printf("unexpected queue result: %#v", result)
			continue
		}

		rawPayload := result[1]
		var job BookingJob
		if err := json.Unmarshal([]byte(rawPayload), &job); err != nil {
			w.logger.Printf("invalid booking job payload: %v payload=%s", err, rawPayload)
			continue
		}

		w.logger.Printf(
			"processing booking job: booking_id=%s user_id=%s slot_id=%s",
			job.BookingID,
			job.UserID,
			job.SlotID,
		)

		lock, acquired, err := w.acquireSlotLock(ctx, job.SlotID)
		if err != nil {
			w.handleJobFailure(ctx, job, err)
			continue
		}

		if !acquired {
			w.handleJobFailure(
				ctx,
				job,
				newRetryableError(
					"slot lock busy for booking_id=%s slot_id=%s",
					job.BookingID,
					job.SlotID,
				),
			)
			continue
		}

		w.logger.Printf("acquired slot lock: booking_id=%s slot_id=%s", job.BookingID, job.SlotID)

		processErr := w.processBooking(ctx, job)
		if processErr != nil {
			w.handleJobFailure(ctx, job, processErr)
		}

		if err := w.releaseSlotLock(ctx, lock); err != nil {
			w.logger.Printf("failed to release slot lock: booking_id=%s slot_id=%s err=%v", job.BookingID, job.SlotID, err)
		} else {
			w.logger.Printf("released slot lock: booking_id=%s slot_id=%s", job.BookingID, job.SlotID)
		}

		if processErr != nil {
			continue
		}

		w.clearRetryCounter(ctx, job.BookingID)
	}
}

func (w *Worker) handleJobFailure(ctx context.Context, job BookingJob, err error) {
	if isRetryableError(err) {
		retryCount, counterErr := w.incrementRetryCounter(ctx, job.BookingID)
		if counterErr != nil {
			w.logger.Printf("failed to increment retry counter: booking_id=%s err=%v", job.BookingID, counterErr)
			return
		}

		if retryCount > w.config.WorkerMaxRetryCount {
			w.logger.Printf(
				"retry limit exceeded, failing booking: booking_id=%s retries=%d err=%v",
				job.BookingID,
				retryCount-1,
				err,
			)
			if failErr := w.markBookingFailed(ctx, job.BookingID, err.Error()); failErr != nil {
				w.logger.Printf("failed to mark booking failed after retry exhaustion: booking_id=%s err=%v", job.BookingID, failErr)
			}
			w.clearRetryCounter(ctx, job.BookingID)
			return
		}

		w.logger.Printf(
			"retrying booking job: booking_id=%s retry=%d/%d reason=%v",
			job.BookingID,
			retryCount,
			w.config.WorkerMaxRetryCount,
			err,
		)
		time.Sleep(time.Duration(w.config.WorkerRetryDelaySeconds) * time.Second)
		if requeueErr := w.requeueBookingJob(ctx, job); requeueErr != nil {
			w.logger.Printf("failed to requeue booking job: booking_id=%s err=%v", job.BookingID, requeueErr)
		}
		return
	}

	w.logger.Printf("permanent booking failure: booking_id=%s err=%v", job.BookingID, err)
	if failErr := w.markBookingFailed(ctx, job.BookingID, err.Error()); failErr != nil {
		w.logger.Printf("failed to mark booking failed: booking_id=%s err=%v", job.BookingID, failErr)
	}
	w.clearRetryCounter(ctx, job.BookingID)
}

func (w *Worker) incrementRetryCounter(ctx context.Context, bookingID string) (int, error) {
	key := "fairbook:retry:booking:" + bookingID
	count, err := w.redis.Incr(ctx, key).Result()
	if err != nil {
		return 0, err
	}

	if count == 1 {
		if err := w.redis.Expire(ctx, key, time.Hour).Err(); err != nil {
			return 0, err
		}
	}

	return int(count), nil
}

func (w *Worker) clearRetryCounter(ctx context.Context, bookingID string) {
	key := "fairbook:retry:booking:" + bookingID
	if err := w.redis.Del(ctx, key).Err(); err != nil {
		w.logger.Printf("failed to clear retry counter: booking_id=%s err=%v", bookingID, err)
	}
}

func (w *Worker) invalidateSlotsCache(ctx context.Context) {
	if err := w.redis.Del(ctx, w.config.SlotsCacheKey).Err(); err != nil {
		w.logger.Printf("failed to invalidate slot cache: key=%s err=%v", w.config.SlotsCacheKey, err)
		return
	}

	w.logger.Printf("invalidated slot cache: key=%s", w.config.SlotsCacheKey)
}

func normalizeBookingID(value string) string {
	return strings.TrimSpace(value)
}
