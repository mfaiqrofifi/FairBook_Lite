package main

import (
	"context"
	"fmt"
	"strings"
	"time"

	gomail "gopkg.in/mail.v2"
)

type EmailSender struct {
	config Config
}

type BookingSuccessEmail struct {
	BookingID string
	UserID    string
	SlotID    string
	SlotName  string
	Status    string
	Recipient string
}

func NewEmailSender(config Config) *EmailSender {
	return &EmailSender{config: config}
}

func (s *EmailSender) Enabled() bool {
	return s.config.SMTPHost != "" &&
		s.config.SMTPFrom != "" &&
		s.config.BookingConfirmationToEmail != ""
}

func (s *EmailSender) SendBookingSuccessEmail(
	ctx context.Context,
	email BookingSuccessEmail,
) error {
	if !s.Enabled() {
		return nil
	}

	message := gomail.NewMessage()
	message.SetHeader("From", s.config.SMTPFrom)
	message.SetHeader("To", email.Recipient)
	message.SetHeader("Subject", fmt.Sprintf("FairBook Lite booking %s confirmed", email.BookingID))
	message.SetBody("text/plain", s.buildBookingSuccessBody(email))

	dialer := gomail.NewDialer(
		s.config.SMTPHost,
		s.config.SMTPPort,
		s.config.SMTPUser,
		s.config.SMTPPassword,
	)
	dialer.Timeout = 10 * time.Second

	done := make(chan error, 1)

	go func() {
		done <- dialer.DialAndSend(message)
	}()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case err := <-done:
		return err
	}
}

func (s *EmailSender) buildBookingSuccessBody(email BookingSuccessEmail) string {
	lines := []string{
		"FairBook Lite booking confirmation",
		"",
		fmt.Sprintf("Booking ID: %s", email.BookingID),
		fmt.Sprintf("User ID: %s", email.UserID),
		fmt.Sprintf("Slot ID: %s", email.SlotID),
		fmt.Sprintf("Slot Name: %s", email.SlotName),
		fmt.Sprintf("Final Status: %s", email.Status),
		"Payment: confirmed and booking finalized successfully.",
	}

	return strings.Join(lines, "\n")
}
