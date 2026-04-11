import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { DEFAULT_SLOTS_CACHE_TTL_SECONDS, REDIS_CLIENT } from './redis.constants';
import { RedisService } from './redis.service';

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const host = configService.get<string>('REDIS_HOST', 'localhost');
        const port = Number(configService.get<string>('REDIS_PORT', '6379'));
        const password = configService.get<string>('REDIS_PASSWORD') || undefined;

        return new Redis({
          host,
          port,
          password,
          maxRetriesPerRequest: 1,
          lazyConnect: false,
        });
      },
    },
    {
      provide: 'SLOTS_CACHE_TTL_SECONDS',
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const ttl = Number(
          configService.get<string>('SLOTS_CACHE_TTL_SECONDS'),
        );

        return Number.isNaN(ttl) || ttl <= 0
          ? DEFAULT_SLOTS_CACHE_TTL_SECONDS
          : ttl;
      },
    },
    RedisService,
  ],
  exports: [RedisService],
})
export class RedisModule {}
