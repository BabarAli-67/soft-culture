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
import { InventoryModule } from "./modules/inventory/inventory.module.js";
import { KdsModule } from "./modules/kds/kds.module.js";
import { CustomerModule } from "./modules/customer/customer.module.js";
import { CouponsModule } from "./modules/coupons/coupons.module.js";
import { BlogModule } from "./modules/blog/blog.module.js";
import { BranchesModule } from "./modules/branches/branches.module.js";
import { ContactModule } from "./modules/contact/contact.module.js";
import { GiftCardsModule } from "./modules/gift-cards/gift-cards.module.js";
import { LoyaltyModule } from "./modules/loyalty/loyalty.module.js";
import { ReferralsModule } from "./modules/referrals/referrals.module.js";
import { SubscriptionsModule } from "./modules/subscriptions/subscriptions.module.js";
import { ReviewsModule } from "./modules/reviews/reviews.module.js";
import { RidersModule } from "./modules/riders/riders.module.js";
import { SlotsModule } from "./modules/slots/slots.module.js";
import { UpsellModule } from "./modules/upsell/upsell.module.js";
import { FinanceModule } from "./modules/finance/finance.module.js";
import { OrdersModule } from "./modules/orders/orders.module.js";
import { PaymentsModule } from "./modules/payments/payments.module.js";
import { PricingModule } from "./modules/pricing/pricing.module.js";
import { RbacModule } from "./modules/rbac/rbac.module.js";
import { StaffModule } from "./modules/rbac/staff.module.js";
import { ReportsModule } from "./modules/reports/reports.module.js";
import { SettingsModule } from "./modules/settings/settings.module.js";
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
        BlogModule,
        BranchesModule,
        CatalogueModule,
        ContactModule,
        CouponsModule,
        CustomerModule,
        FinanceModule,
        GiftCardsModule,
        InventoryModule,
        KdsModule,
        LoyaltyModule,
        OrdersModule,
        PaymentsModule,
        PricingModule,
        RbacModule,
        RealtimeModule,
        ReportsModule,
        ReferralsModule,
        ReviewsModule,
        RidersModule,
        SettingsModule,
        ShopModule,
        SlotsModule,
        SubscriptionsModule,
        StaffModule,
        UpsellModule,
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
