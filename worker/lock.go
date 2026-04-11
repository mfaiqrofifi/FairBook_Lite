package main

import (
	"context"
	"encoding/json"
	"fmt"
	"time"
)

type SlotLock struct {
	Key   string
	Token string
}

func (w *Worker) acquireSlotLock(
	ctx context.Context,
	slotID string,
) (*SlotLock, bool, error) {
	lock := &SlotLock{
		Key:   fmt.Sprintf("fairbook:lock:slot:%s", slotID),
		Token: fmt.Sprintf("%d", time.Now().UnixNano()),
	}

	acquired, err := w.redis.SetNX(
		ctx,
		lock.Key,
		lock.Token,
		time.Duration(w.config.SlotLockTTLSeconds)*time.Second,
	).Result()
	if err != nil {
		return nil, false, newRetryableError("redis lock acquisition failed: %v", err)
	}

	return lock, acquired, nil
}

func (w *Worker) releaseSlotLock(ctx context.Context, lock *SlotLock) error {
	const releaseScript = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
	return redis.call("DEL", KEYS[1])
end
return 0
`

	return w.redis.Eval(ctx, releaseScript, []string{lock.Key}, lock.Token).Err()
}

func (w *Worker) requeueBookingJob(ctx context.Context, job BookingJob) error {
	payload, err := json.Marshal(job)
	if err != nil {
		return err
	}

	return w.redis.RPush(ctx, w.config.QueueName, payload).Err()
}
