import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SlotEntity } from '../database/entities/slot.entity';
import { RedisService } from '../redis/redis.service';
import { SlotResponseDto } from './dto/slot-response.dto';

export const SLOTS_LIST_CACHE_KEY = 'fairbook:slots:list';

@Injectable()
export class SlotsService {
  private readonly logger = new Logger(SlotsService.name);

  constructor(
    @InjectRepository(SlotEntity)
    private readonly slotsRepository: Repository<SlotEntity>,
    private readonly redisService: RedisService,
  ) {}

  async listSlots(): Promise<SlotResponseDto[]> {
    try {
      const cachedSlots =
        await this.redisService.getJson<SlotResponseDto[]>(SLOTS_LIST_CACHE_KEY);

      if (cachedSlots) {
        this.logger.log(`Cache hit for key "${SLOTS_LIST_CACHE_KEY}"`);
        return cachedSlots;
      }

      this.logger.log(`Cache miss for key "${SLOTS_LIST_CACHE_KEY}"`);

      const slots = await this.slotsRepository.find({
        order: {
          id: 'ASC',
        },
      });

      const response = slots.map((slot) => ({
        id: slot.id,
        name: slot.name,
        quota: slot.quota,
        remaining_quota: slot.remainingQuota,
      }));

      await this.redisService.setJson(SLOTS_LIST_CACHE_KEY, response);

      return response;
    } catch (error) {
      throw new InternalServerErrorException('Failed to load slots');
    }
  }

  async invalidateSlotsListCache(): Promise<void> {
    await this.redisService.delete(SLOTS_LIST_CACHE_KEY);
    this.logger.log(`Cache invalidated for key "${SLOTS_LIST_CACHE_KEY}"`);
  }
}
