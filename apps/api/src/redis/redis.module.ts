import { Global, Inject, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import { Redis } from "ioredis";
import { ENV, type Env } from "../config/env.js";

export const REDIS = Symbol("REDIS");

function connect(env: Env): Redis {
  const logger = new Logger("Redis");
  const redis = new Redis(env.REDIS_URL, {
    // Fail at once while Redis is away instead of holding requests in a queue.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    commandTimeout: 1_000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
  });

  // It retries forever and reports every attempt. Log only the changes.
  let available: boolean | undefined;
  redis.on("ready", () => {
    if (available !== true) logger.log("Connected");
    available = true;
  });
  redis.on("error", (error) => {
    if (available !== false) logger.error(`Unavailable: ${error.message}`);
    available = false;
  });
  redis.on("close", () => {
    if (available === true) logger.warn("Connection lost");
    available = false;
  });
  return redis;
}

@Global()
@Module({ providers: [{ provide: REDIS, useFactory: connect, inject: [ENV] }], exports: [REDIS] })
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  onApplicationShutdown(): void {
    this.redis.disconnect();
  }
}
