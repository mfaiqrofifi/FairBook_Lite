import { Test, TestingModule } from '@nestjs/testing';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

describe('PaymentsController', () => {
  let paymentsController: PaymentsController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        {
          provide: PaymentsService,
          useValue: {
            handleMidtransCallback: jest.fn().mockResolvedValue({
              success: true,
            }),
          },
        },
      ],
    }).compile();

    paymentsController = app.get<PaymentsController>(PaymentsController);
  });

  it('should return a reachable health response for callback URL checks', () => {
    expect(paymentsController.getMidtransCallbackHealth()).toEqual({
      data: {
        success: true,
        message: 'Midtrans callback endpoint is reachable',
      },
    });
  });

  it('should wrap midtrans callback responses in a data object', async () => {
    await expect(
      paymentsController.handleMidtransCallback({
        order_id: 'booking-1',
        status_code: '200',
        gross_amount: '10000.00',
        signature_key: 'valid-signature',
        transaction_status: 'settlement',
      }),
    ).resolves.toEqual({
      data: {
        success: true,
      },
    });
  });

  it('should return a health response for empty callback test payloads', async () => {
    await expect(paymentsController.handleMidtransCallback({})).resolves.toEqual({
      data: {
        success: true,
        message: 'Midtrans callback endpoint is reachable',
      },
    });
  });
});
