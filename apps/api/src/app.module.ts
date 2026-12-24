import { type DynamicModule, Global, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_PIPE } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import type { DestinationStream } from "pino";
import { loggerOptions } from "./common/logging.js";
import { ProblemFilter } from "./common/problem.filter.js";
import { validationPipe } from "./common/validation.js";
import { ENV, type Env } from "./config/env.js";
import { DatabaseModule } from "./database/database.module.js";
import { AuditModule } from "./modules/audit/audit.module.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CatalogueModule } from "./modules/catalogue/catalogue.module.js";
import { HealthController } from "./modules/health/health.controller.js";
import { OrdersModule } from "./modules/orders/orders.module.js";
import { PaymentsModule } from "./modules/payments/payments.module.js";
import { PricingModule } from "./modules/pricing/pricing.module.js";
import { RbacModule } from "./modules/rbac/rbac.module.js";
import { RealtimeModule } from "./modules/realtime/realtime.module.js";
import { ShopModule } from "./modules/shop/shop.module.js";
import { WebhooksModule } from "./modules/webhooks/webhooks.module.js";
import { RedisThrottlerStorage } from "./redis/redis-throttler.storage.js";
import { RedisModule } from "./redis/redis.module.js";

/** Per caller and route. Sensitive routes set a lower limit with @Throttle. */
const RATE_LIMIT = { ttl: 60_000, limit: 120 };

@Global()
@Module({})
export class AppModule {
  static register(env: Env, logStream?: DestinationStream): DynamicModule {
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerOptions(logStream)),
        DatabaseModule,
        RedisModule,
        ThrottlerModule.forRootAsync({
          inject: [RedisThrottlerStorage],
          useFactory: (storage: RedisThrottlerStorage) => ({ throttlers: [RATE_LIMIT], storage }),
        }),
        AuditModule,
        AuthModule,
        CatalogueModule,
        OrdersModule,
        PaymentsModule,
        PricingModule,
        RbacModule,
        RealtimeModule,
        ShopModule,
        WebhooksModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: ENV, useValue: env },
        RedisThrottlerStorage,
        { provide: APP_FILTER, useClass: ProblemFilter },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_PIPE, useFactory: validationPipe },
      ],
      exports: [ENV, RedisThrottlerStorage],
    };
  }
}
