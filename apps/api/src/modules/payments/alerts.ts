import { Injectable, Logger } from "@nestjs/common";

/**
 * Things a person has to know about. They go to the log as errors with an `alert`
 * field, which the hosting's log alarm watches for. A flagged payment is also marked in
 * the database. Give only codes and names here: never a message, phone or key.
 */
@Injectable()
export class Alerts {
  private readonly alerts = new Logger("Alerts");
  private readonly security = new Logger("Security");

  raise(alert: string, details: Record<string, string | number | null>): void {
    this.alerts.error({ alert, ...details, msg: "A payment needs a person to look at it" });
  }

  /** The security log: somebody tried something that an honest caller does not. */
  suspicious(securityEvent: string, details: Record<string, string | number | null>): void {
    this.security.warn({ securityEvent, ...details, msg: "A payment message was refused" });
  }
}
