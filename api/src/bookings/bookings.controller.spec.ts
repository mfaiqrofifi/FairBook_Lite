import { Test, TestingModule } from '@nestjs/testing';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

describe('BookingsController', () => {
  let bookingsController: BookingsController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [BookingsController],
      providers: [
        {
          provide: BookingsService,
          useValue: {
            createBooking: jest.fn().mockResolvedValue({
              id: '1',
              user_id: 'user-123',
              slot_id: '1',
              status: 'pending_payment',
              created_at: '2026-04-11T00:00:00.000Z',
              payment: {
                id: '10',
                provider: 'midtrans_snap',
                amount: '10000',
                status: 'pending',
                payment_token: 'snap-token-123',
                payment_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/mock',
                expired_at: '2026-04-11T00:15:00.000Z',
              },
            }),
            getBooking: jest.fn().mockResolvedValue({
              id: '1',
              user_id: 'user-123',
              slot_id: '1',
              status: 'pending_payment',
              created_at: '2026-04-11T00:00:00.000Z',
              payment: {
                id: '10',
                provider: 'midtrans_snap',
                amount: '10000',
                status: 'pending',
                payment_token: 'snap-token-123',
                payment_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/mock',
                expired_at: '2026-04-11T00:15:00.000Z',
              },
            }),
          },
        },
      ],
    }).compile();

    bookingsController = app.get<BookingsController>(BookingsController);
  });

  it('should wrap create booking responses in a data object', async () => {
    await expect(
      bookingsController.createBooking({
        user_id: 'user-123',
        slot_id: '1',
        idempotency_key: 'unique-key-abc',
      }),
    ).resolves.toEqual({
      data: {
        id: '1',
        user_id: 'user-123',
        slot_id: '1',
        status: 'pending_payment',
        created_at: '2026-04-11T00:00:00.000Z',
        payment: {
          id: '10',
          provider: 'midtrans_snap',
          amount: '10000',
          status: 'pending',
          payment_token: 'snap-token-123',
          payment_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/mock',
          expired_at: '2026-04-11T00:15:00.000Z',
        },
      },
    });
  });

  it('should wrap get booking responses in a data object', async () => {
    await expect(bookingsController.getBooking('1')).resolves.toEqual({
      data: {
        id: '1',
        user_id: 'user-123',
        slot_id: '1',
        status: 'pending_payment',
        created_at: '2026-04-11T00:00:00.000Z',
        payment: {
          id: '10',
          provider: 'midtrans_snap',
          amount: '10000',
          status: 'pending',
          payment_token: 'snap-token-123',
          payment_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/mock',
          expired_at: '2026-04-11T00:15:00.000Z',
        },
      },
    });
  });
});
