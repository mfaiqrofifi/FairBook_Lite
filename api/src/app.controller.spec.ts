import { Test, TestingModule } from '@nestjs/testing';
import { SlotsController } from './slots/slots.controller';
import { SlotsService } from './slots/slots.service';

describe('SlotsController', () => {
  let slotsController: SlotsController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [SlotsController],
      providers: [
        {
          provide: SlotsService,
          useValue: {
            listSlots: jest.fn().mockResolvedValue([
              {
                id: '1',
                name: 'Morning Batch',
                quota: 10,
                remaining_quota: 10,
              },
            ]),
          },
        },
      ],
    }).compile();

    slotsController = app.get<SlotsController>(SlotsController);
  });

  it('should return slots in a data wrapper', async () => {
    await expect(slotsController.listSlots()).resolves.toEqual({
      data: [
        {
          id: '1',
          name: 'Morning Batch',
          quota: 10,
          remaining_quota: 10,
        },
      ],
    });
  });
});
