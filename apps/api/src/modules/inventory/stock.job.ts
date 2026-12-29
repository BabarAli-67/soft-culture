import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { DeductionService } from "./deduction.service.js";
import { OrderEvents } from "../orders/order.events.js";

/** How often the queue is looked at when nothing has happened. */
const EVERY = 5_000;

/**
 * Moves stock in the background, so a barista never waits on the store room.
 *
 * The database is the queue: a task is a row, so nothing is lost in a restart and
 * several servers can share the work. Every round sweeps for orders that have
 * reached their moment, then works through what is waiting. An order change wakes
 * it at once, so in practice stock moves within a moment of the kitchen's tap.
 */
@Injectable()
export class StockJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(StockJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    private readonly deduction: DeductionService,
    private readonly events: OrderEvents,
  ) {}

  onApplicationBootstrap(): void {
    this.events.on("order.moved", () => void this.kick());
    this.timer = setInterval(() => void this.kick(), EVERY).unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** One sweep and one drain. A round already in flight is joined, not doubled. */
  async kick(): Promise<void> {
    if (this.stopped) return;
    this.running ??= this.round().finally(() => (this.running = undefined));
    await this.running;
  }

  private async round(): Promise<void> {
    try {
      await this.deduction.sweep();
      await this.deduction.drain();
    } catch (error) {
      // The queue keeps its rows: the next round picks up exactly where this stopped.
      this.logger.error(`The stock queue was not worked through: ${(error as Error).name}`);
    }
  }
}
