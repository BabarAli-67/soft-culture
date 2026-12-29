import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { OrderEventsModule } from "../orders/order.events.js";
import { CustomerGateway } from "./customer.gateway.js";
import { RealtimeService } from "./realtime.service.js";
import { StaffGateway } from "./staff.gateway.js";
import { TrackingTokens } from "./tracking-token.js";

@Module({
  imports: [AuthModule, OrderEventsModule],
  providers: [CustomerGateway, StaffGateway, RealtimeService, TrackingTokens],
  exports: [TrackingTokens],
})
export class RealtimeModule {}
