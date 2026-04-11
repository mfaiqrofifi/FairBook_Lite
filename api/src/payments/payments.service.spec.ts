import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { PaymentEntity } from '../database/entities/payment.entity';
import { ReservationEntity } from '../database/entities/reservation.entity';
import { QueueService } from '../queue/queue.service';
import { MidtransCallbackDto } from './dto/midtrans-callback.dto';
import { MidtransService } from './midtrans.service';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  let paymentsService: PaymentsService;
  let dataSource: {
    transaction: jest.Mock;
  };
  let queueService: {
    enqueueBookingJob: jest.Mock;
  };
  let midtransService: {
    verifySignature: jest.Mock;
    extractBookingIdFromOrderId: jest.Mock;
  };

  const paymentRepository = {};
  const reservationsRepository = {};

  const basePayload: MidtransCallbackDto = {
    order_id: 'booking-12',
    status_code: '200',
    gross_amount: '10000.00',
    signature_key: 'valid-signature',
    transaction_status: 'settlement',
  };

  beforeEach(async () => {
    dataSource = {
      transaction: jest.fn(),
    };

    queueService = {
      enqueueBookingJob: jest.fn().mockResolvedValue(undefined),
    };

    midtransService = {
      verifySignature: jest.fn().mockReturnValue(true),
      extractBookingIdFromOrderId: jest.fn().mockReturnValue('12'),
    };

    const app: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        {
          provide: getDataSourceToken(),
          useValue: dataSource,
        },
        {
          provide: getRepositoryToken(PaymentEntity),
          useValue: paymentRepository,
        },
        {
          provide: getRepositoryToken(ReservationEntity),
          useValue: reservationsRepository,
        },
        {
          provide: MidtransService,
          useValue: midtransService,
        },
        {
          provide: QueueService,
          useValue: queueService,
        },
      ],
    }).compile();

    paymentsService = app.get<PaymentsService>(PaymentsService);
  });

  it('should enqueue booking finalization when payment becomes confirmed', async () => {
    const paymentsRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: '22',
        bookingId: '12',
        status: 'pending',
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };

    const reservationsRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: '12',
        userId: 'simulator-user',
        slotId: '1',
        status: 'pending_payment',
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };

    dataSource.transaction.mockImplementation(async (callback) =>
      callback({
        getRepository: jest
          .fn()
          .mockImplementation((entity) =>
            entity === PaymentEntity ? paymentsRepository : reservationsRepository,
          ),
      }),
    );

    await expect(paymentsService.handleMidtransCallback(basePayload)).resolves.toEqual({
      success: true,
    });

    expect(queueService.enqueueBookingJob).toHaveBeenCalledWith({
      booking_id: '12',
      user_id: 'simulator-user',
      slot_id: '1',
      idempotency_key: '',
    });
  });

  it('should not enqueue booking finalization for pending payment callbacks', async () => {
    const paymentsRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: '22',
        bookingId: '12',
        status: 'pending',
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };

    const reservationsRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: '12',
        userId: 'simulator-user',
        slotId: '1',
        status: 'pending_payment',
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };

    dataSource.transaction.mockImplementation(async (callback) =>
      callback({
        getRepository: jest
          .fn()
          .mockImplementation((entity) =>
            entity === PaymentEntity ? paymentsRepository : reservationsRepository,
          ),
      }),
    );

    await expect(
      paymentsService.handleMidtransCallback({
        ...basePayload,
        transaction_status: 'pending',
      }),
    ).resolves.toEqual({
      success: true,
    });

    expect(queueService.enqueueBookingJob).not.toHaveBeenCalled();
  });
});
