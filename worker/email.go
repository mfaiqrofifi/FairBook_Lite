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
	message.SetHeader(
		"Subject",
		fmt.Sprintf("FairBook Lite: Booking %s confirmed for %s", email.BookingID, email.SlotName),
	)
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
		"Hi,",
		"",
		"Your FairBook Lite booking has been completed successfully.",
		"",
		fmt.Sprintf("Booking ID: %s", email.BookingID),
		fmt.Sprintf("User ID: %s", email.UserID),
		fmt.Sprintf("Slot ID: %s", email.SlotID),
		fmt.Sprintf("Slot Name: %s", email.SlotName),
		fmt.Sprintf("Final Status: %s", email.Status),
		"Payment: confirmed",
		"",
		"Summary:",
		fmt.Sprintf("- Booking reference: %s", email.BookingID),
		fmt.Sprintf("- Reserved slot: %s (slot %s)", email.SlotName, email.SlotID),
		"- Processing result: your booking has been finalized",
		"",
		"This confirmation email is sent automatically after successful payment and safe async booking finalization.",
		"",
		"Thanks,",
		"FairBook Lite",
	}

	return strings.Join(lines, "\n")
}
