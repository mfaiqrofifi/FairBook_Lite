package main

import "fmt"

type JobProcessingError struct {
	Message   string
	Retryable bool
}

func (e *JobProcessingError) Error() string {
	return e.Message
}

func newRetryableError(format string, args ...any) error {
	return &JobProcessingError{
		Message:   fmt.Sprintf(format, args...),
		Retryable: true,
	}
}

func newPermanentError(format string, args ...any) error {
	return &JobProcessingError{
		Message:   fmt.Sprintf(format, args...),
		Retryable: false,
	}
}

func isRetryableError(err error) bool {
	jobErr, ok := err.(*JobProcessingError)
	return ok && jobErr.Retryable
}
