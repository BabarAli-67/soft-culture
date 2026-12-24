import { Module } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { OrderEventsModule } from "../orders/order.events.js";
import { ShopModule } from "../shop/shop.module.js";
import { Alerts } from "./alerts.js";
import { CodeSender, LogCodeSender } from "./code-sender.js";
import { PAYMENT_PROVIDERS } from "./payment-provider.js";
import { PaymentsController } from "./payments.controller.js";
import { PaymentsService } from "./payments.service.js";
import { paymentProviders } from "./providers/index.js";
import { PhoneCodesService } from "./phone-codes.service.js";
import { UnpaidOrdersJob } from "./unpaid-orders.job.js";

@Module({
  imports: [OrderEventsModule, ShopModule],
  controllers: [PaymentsController],
  providers: [
    ...[Alerts, PaymentsService, PhoneCodesService, UnpaidOrdersJob],
    { provide: CodeSender, useClass: LogCodeSender },
    { provide: PAYMENT_PROVIDERS, inject: [ENV], useFactory: (env: Env) => paymentProviders(env) },
  ],
  // The webhook routes need the list too, to find the company a message came from.
  exports: [PaymentsService, PhoneCodesService, PAYMENT_PROVIDERS],
})
export class PaymentsModule {}
