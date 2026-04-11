package main

import (
	"context"
	"fmt"
	"html"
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
	message.AddAlternative("text/html", s.buildBookingSuccessHTML(email))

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

func (s *EmailSender) buildBookingSuccessHTML(email BookingSuccessEmail) string {
	bookingID := html.EscapeString(email.BookingID)
	userID := html.EscapeString(email.UserID)
	slotID := html.EscapeString(email.SlotID)
	slotName := html.EscapeString(email.SlotName)
	status := html.EscapeString(strings.ToUpper(email.Status))

	return fmt.Sprintf(`
<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#1f2937;">
    <div style="max-width:640px;margin:0 auto;padding:32px 16px;">
      <div style="background:linear-gradient(135deg,#0f172a,#1d4ed8);border-radius:20px;padding:28px 32px;color:#ffffff;">
        <div style="font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:0.8;">FairBook Lite</div>
        <h1 style="margin:12px 0 8px;font-size:28px;line-height:1.2;">Booking Confirmed</h1>
        <p style="margin:0;font-size:15px;line-height:1.6;opacity:0.92;">
          Your payment has been confirmed and your booking has been finalized successfully.
        </p>
      </div>

      <div style="background:#ffffff;border:1px solid #dbe4f0;border-radius:20px;padding:28px 32px;margin-top:18px;box-shadow:0 12px 30px rgba(15,23,42,0.06);">
        <div style="display:inline-block;background:#dcfce7;color:#166534;border-radius:999px;padding:8px 14px;font-size:12px;font-weight:700;letter-spacing:0.4px;">
          STATUS: %s
        </div>

        <h2 style="margin:22px 0 18px;font-size:20px;color:#0f172a;">Booking Summary</h2>

        <table role="presentation" style="width:100%%;border-collapse:collapse;font-size:15px;">
          <tr>
            <td style="padding:10px 0;color:#64748b;width:38%%;">Booking ID</td>
            <td style="padding:10px 0;font-weight:600;color:#0f172a;">%s</td>
          </tr>
          <tr>
            <td style="padding:10px 0;color:#64748b;">User ID</td>
            <td style="padding:10px 0;font-weight:600;color:#0f172a;">%s</td>
          </tr>
          <tr>
            <td style="padding:10px 0;color:#64748b;">Slot ID</td>
            <td style="padding:10px 0;font-weight:600;color:#0f172a;">%s</td>
          </tr>
          <tr>
            <td style="padding:10px 0;color:#64748b;">Slot Name</td>
            <td style="padding:10px 0;font-weight:600;color:#0f172a;">%s</td>
          </tr>
          <tr>
            <td style="padding:10px 0;color:#64748b;">Payment Status</td>
            <td style="padding:10px 0;font-weight:600;color:#0f172a;">Confirmed</td>
          </tr>
        </table>

        <div style="margin-top:22px;padding:18px 20px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:16px;">
          <div style="font-size:14px;font-weight:700;color:#1d4ed8;margin-bottom:8px;">What happened</div>
          <div style="font-size:14px;line-height:1.7;color:#334155;">
            FairBook Lite received a successful payment confirmation, processed your booking asynchronously, and safely finalized your reservation.
          </div>
        </div>
      </div>

      <div style="padding:18px 8px 0;text-align:center;font-size:12px;line-height:1.7;color:#64748b;">
        This is a demo confirmation email generated by FairBook Lite after a booking reaches the final success state.
      </div>
    </div>
  </body>
</html>`, status, bookingID, userID, slotID, slotName)
}
