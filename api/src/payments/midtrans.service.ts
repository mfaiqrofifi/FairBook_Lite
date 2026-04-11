import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import * as midtransClient from 'midtrans-client';
import { MidtransCallbackDto } from './dto/midtrans-callback.dto';

const DEFAULT_PAYMENT_EXPIRY_MINUTES = 15;

export type CreateMidtransSnapTransactionInput = {
  bookingId: string;
  userId: string;
  slotId: string;
  slotName: string;
  amount: number;
};

export type MidtransSnapTransactionResult = {
  orderId: string;
  transactionToken: string;
  redirectUrl: string;
  expiresAt: Date;
};

@Injectable()
export class MidtransService {
  constructor(private readonly configService: ConfigService) {}

  async createSnapTransaction(
    input: CreateMidtransSnapTransactionInput,
  ): Promise<MidtransSnapTransactionResult> {
    const serverKey = this.configService.get<string>('MIDTRANS_SERVER_KEY');
    const clientKey = this.configService.get<string>('MIDTRANS_CLIENT_KEY');
    const isProduction =
      this.configService.get<string>('MIDTRANS_IS_PRODUCTION', 'false') ===
      'true';

    if (!serverKey || !clientKey) {
      throw new ServiceUnavailableException(
        'Midtrans sandbox configuration is missing',
      );
    }

    const snap = new midtransClient.Snap({
      isProduction,
      serverKey,
      clientKey,
    });

    const orderId = this.buildOrderId(input.bookingId);
    const expiresAt = this.buildExpiryDate();

    try {
      const transaction = await snap.createTransaction({
        transaction_details: {
          order_id: orderId,
          gross_amount: input.amount,
        },
        credit_card: {
          secure: true,
        },
        item_details: [
          {
            id: `slot-${input.slotId}`,
            price: input.amount,
            quantity: 1,
            name: input.slotName,
          },
        ],
        customer_details: {
          first_name: input.userId,
        },
        expiry: {
          unit: 'minute',
          duration: DEFAULT_PAYMENT_EXPIRY_MINUTES,
        },
      });

      return {
        orderId,
        transactionToken: String(transaction.token),
        redirectUrl: String(transaction.redirect_url),
        expiresAt,
      };
    } catch (error) {
      const midtransError = error as {
        message?: string;
        ApiResponse?: { status_message?: string };
      };

      throw new BadGatewayException(
        midtransError.ApiResponse?.status_message ??
          midtransError.message ??
          'Failed to create Midtrans Snap transaction',
      );
    }
  }

  buildOrderId(bookingId: string): string {
    return `booking-${bookingId}`;
  }

  extractBookingIdFromOrderId(orderId: string): string {
    const match = orderId.match(/^booking-(\d+)$/);

    if (!match) {
      throw new BadGatewayException(`Invalid Midtrans order_id=${orderId}`);
    }

    return match[1];
  }

  verifySignature(payload: MidtransCallbackDto): boolean {
    const serverKey = this.configService.get<string>('MIDTRANS_SERVER_KEY');

    if (!serverKey) {
      throw new ServiceUnavailableException(
        'Midtrans sandbox configuration is missing',
      );
    }

    const expectedSignature = createHash('sha512')
      .update(
        `${payload.order_id}${payload.status_code}${payload.gross_amount}${serverKey}`,
      )
      .digest('hex');

    return expectedSignature === payload.signature_key;
  }

  private buildExpiryDate(): Date {
    const expiresAt = new Date();
    expiresAt.setMinutes(
      expiresAt.getMinutes() + DEFAULT_PAYMENT_EXPIRY_MINUTES,
    );
    return expiresAt;
  }
}
