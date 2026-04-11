import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';
import { BookingJobPayload } from './booking-job.payload';
import { DEFAULT_BOOKINGS_QUEUE_NAME } from './queue.constants';

@Injectable()
export class QueueService {
  private readonly logger = new Logger(QueueService.name);
  private readonly bookingsQueueName: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {
    this.bookingsQueueName = this.configService.get<string>(
      'BOOKINGS_QUEUE_NAME',
      DEFAULT_BOOKINGS_QUEUE_NAME,
    );
  }

  async enqueueBookingJob(payload: BookingJobPayload): Promise<void> {
    await this.redisService.leftPushJson(this.bookingsQueueName, payload);

    this.logger.log(`Enqueued booking job for reservation ${payload.booking_id}`);
  }
}
