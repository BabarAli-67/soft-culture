import { Inject, Injectable, Logger } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";
import type { Redis } from "ioredis";
import { REDIS } from "./redis.module.js";

type Hit = Awaited<ReturnType<ThrottlerStorage["increment"]>>;

/**
 * Counts requests in Redis, so the limit holds across every API instance. Each
 * window starts with a caller's first request; once over the limit they wait for
 * it to end. (`blockDuration` is not supported.)
 *
 * If Redis is down, requests are let through: customers can still order, and
 * /v1/health reports the outage.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async increment(key: string, ttl: number, limit: number, _blockDuration: number, throttlerName: string): Promise<Hit> {
    try {
      const name = `rate-limit:${throttlerName}:${key}`;
      // One transaction: a counter can never be left without an expiry.
      const replies = await this.redis.multi().set(name, 0, "PX", ttl, "NX").incr(name).pttl(name).exec();
      const [, hits, remaining] = (replies ?? []).map(([error, value]) => {
        if (error) throw error;
        return Number(value);
      });
      if (hits === undefined || remaining === undefined) throw new Error("Redis returned no reply");

      const seconds = Math.ceil(remaining / 1_000);
      const isBlocked = hits > limit;
      return { totalHits: hits, timeToExpire: seconds, isBlocked, timeToBlockExpire: isBlocked ? seconds : 0 };
    } catch (error) {
      this.logger.warn(`Rate limit skipped: ${(error as Error).message}`);
      return { totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 };
    }
  }
}
