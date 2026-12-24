import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import type { OrderUpdate } from "@sc/shared";
import { OrderEvents, type OrderMoved } from "../orders/order.events.js";
import { CustomerGateway } from "./customer.gateway.js";
import { ORDER_UPDATE } from "./rooms.js";
import { StaffGateway } from "./staff.gateway.js";

/**
 * Turns "this order moved" into one short message in both rooms. The message carries
 * no personal data and is not the new state: it only tells a page to ask again.
 */
@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly events: OrderEvents,
    private readonly customers: CustomerGateway,
    private readonly staff: StaffGateway,
  ) {}

  private readonly moved = (order: OrderMoved): void => {
    const update: OrderUpdate = { code: order.code, status: order.to, at: order.at.toISOString() };
    this.customers.tell(order.code, ORDER_UPDATE, update);
    this.staff.tell(order.branchId, ORDER_UPDATE, { ...update, orderId: order.orderId });
  };

  onModuleInit(): void {
    this.events.on("order.moved", this.moved);
  }

  onModuleDestroy(): void {
    this.events.off("order.moved", this.moved);
  }
}
