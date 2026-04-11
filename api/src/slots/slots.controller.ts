import { Controller, Get } from '@nestjs/common';
import { SlotResponseDto } from './dto/slot-response.dto';
import { SlotsService } from './slots.service';

@Controller('slots')
export class SlotsController {
  constructor(private readonly slotsService: SlotsService) {}

  @Get()
  async listSlots(): Promise<{ data: SlotResponseDto[] }> {
    const slots = await this.slotsService.listSlots();

    return {
      data: slots,
    };
  }
}
