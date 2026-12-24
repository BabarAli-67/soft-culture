import { Controller, Get, Header, HttpStatus, Inject, Logger, Res } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import type { Redis } from "ioredis";
import { VERSION } from "../../config/version.js";
import { PrismaService } from "../../database/prisma.service.js";
import { REDIS } from "../../redis/redis.module.js";

type State = "up" | "down";

export interface Health {
  status: "ok" | "unavailable";
  db: State;
  redis: State;
  version: string;
}

const CHECK_TIMEOUT_MS = 2_000;

const state = { type: "string", enum: ["up", "down"] };
const schema = {
  type: "object",
  required: ["status", "db", "redis", "version"],
  properties: { status: { type: "string", enum: ["ok", "unavailable"] }, db: state, redis: state, version: { type: "string" } },
};

@Controller("health")
@SkipThrottle()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Whether the API can reach its database and Redis" })
  @ApiOkResponse({ schema })
  @ApiServiceUnavailableResponse({ schema })
  async check(@Res({ passthrough: true }) response: Response): Promise<Health> {
    const [db, redis] = await Promise.all([
      this.probe("Database", () => this.prisma.$queryRaw`SELECT 1`),
      this.probe("Redis", () => this.redis.ping()),
    ]);
    const healthy = db === "up" && redis === "up";
    if (!healthy) response.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: healthy ? "ok" : "unavailable", db, redis, version: VERSION };
  }

  private async probe(name: string, check: () => Promise<unknown>): Promise<State> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${CHECK_TIMEOUT_MS} ms`)), CHECK_TIMEOUT_MS);
    });
    try {
      await Promise.race([check(), timeout]);
      return "up";
    } catch (error) {
      this.logger.warn(`${name} check failed: ${(error as Error).message}`);
      return "down";
    } finally {
      clearTimeout(timer);
    }
  }
}
