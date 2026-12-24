import { EventEmitter } from "node:events";
import { Injectable, Module } from "@nestjs/common";
import type { OrderStatus } from "@sc/shared";

export interface OrderPlaced {
  branchId: string;
  orderId: string;
  code: string;
}

/** Every status change, from the one place that writes them. */
export interface OrderMoved extends OrderPlaced {
  /** Null only on the first row: before that the order did not exist. */
  from: OrderStatus | null;
  to: OrderStatus;
  at: Date;
}

/**
 * Announces "order.placed" inside this process, once per order and only after it is
 * saved: at once for cash, or when the payment is verified. The kitchen screen
 * (SC-4.4) and the messages to customers (SC-3.6) listen here.
 *
 * "order.moved" fires on every status change, placing included, and carries the
 * statuses either side of it. The live connection (SC-3.7) listens for that one.
 */
@Injectable()
export class OrderEvents extends EventEmitter<{ "order.placed": [OrderPlaced]; "order.moved": [OrderMoved] }> {}

@Module({ providers: [OrderEvents], exports: [OrderEvents] })
export class OrderEventsModule {}
