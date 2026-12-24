import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module.js";
import { WebhooksController } from "./webhooks.controller.js";

@Module({ imports: [PaymentsModule], controllers: [WebhooksController] })
export class WebhooksModule {}
