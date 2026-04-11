import { IsNotEmpty, IsString } from 'class-validator';

export class CreateBookingDto {
  @IsString()
  @IsNotEmpty()
  user_id: string;

  @IsString()
  @IsNotEmpty()
  slot_id: string;

  @IsString()
  @IsNotEmpty()
  idempotency_key: string;
}
