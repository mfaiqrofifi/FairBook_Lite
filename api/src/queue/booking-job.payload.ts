export class BookingJobPayload {
  booking_id: string;
  user_id: string;
  slot_id: string;
  idempotency_key: string;
}
