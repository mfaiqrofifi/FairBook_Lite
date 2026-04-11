export class BookingPaymentResponseDto {
  id: string;
  provider: string;
  amount: string;
  status: string;
  payment_token: string | null;
  payment_url: string | null;
  expired_at: string | null;
}

export class BookingResponseDto {
  id: string;
  user_id: string;
  slot_id: string;
  status: string;
  created_at: string;
  payment: BookingPaymentResponseDto | null;
}
