import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { MidtransCallbackDto } from './dto/midtrans-callback.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('midtrans-callback')
  getMidtransCallbackHealth(): { data: { success: true; message: string } } {
    return {
      data: {
        success: true,
        message: 'Midtrans callback endpoint is reachable',
      },
    };
  }

  @Post('midtrans-callback')
  @HttpCode(200)
  async handleMidtransCallback(
    @Body() payload: unknown,
  ): Promise<{ data: { success: true; message?: string } }> {
    if (!this.isMidtransNotificationPayload(payload)) {
      return {
        data: {
          success: true,
          message: 'Midtrans callback endpoint is reachable',
        },
      };
    }

    const result = await this.paymentsService.handleMidtransCallback(
      payload as MidtransCallbackDto,
    );

    return {
      data: result,
    };
  }

  private isMidtransNotificationPayload(
    payload: unknown,
  ): payload is MidtransCallbackDto {
    if (!payload || typeof payload !== 'object') {
      return false;
    }

    const candidate = payload as Record<string, unknown>;

    return (
      typeof candidate.order_id === 'string' &&
      typeof candidate.status_code === 'string' &&
      typeof candidate.gross_amount === 'string' &&
      typeof candidate.signature_key === 'string' &&
      typeof candidate.transaction_status === 'string'
    );
  }
}
