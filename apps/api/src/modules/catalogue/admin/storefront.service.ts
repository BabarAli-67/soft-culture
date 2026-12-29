import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ENV, type Env } from "../../../config/env.js";
import { CatalogueEvents } from "../catalogue.events.js";

/** Long enough for a slow website, short enough that nobody waits on it. */
const GIVE_UP_MS = 5_000;
/** Several edits in a row cost one refresh. */
const SETTLE_MS = 400;

/**
 * Tells the shop website to throw its copy of the menu away after a change, so
 * a new price is on the website at once rather than within the minute its own
 * cache would take (AC-4.5-1).
 *
 * The call is made in the background: if the website is down, the edit still
 * stands and the website catches up by itself within 60 seconds.
 */
@Injectable()
export class StorefrontService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorefrontService.name);
  private soon: ReturnType<typeof setTimeout> | null = null;
  private readonly listener = (): void => this.later();
  /** Tests wait on this to know the call has been made. */
  private running: Promise<void> = Promise.resolve();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly events: CatalogueEvents,
  ) {}

  onModuleInit(): void {
    this.events.on("catalogue.changed", this.listener);
  }

  onModuleDestroy(): void {
    this.events.off("catalogue.changed", this.listener);
    if (this.soon !== null) clearTimeout(this.soon);
  }

  private later(): void {
    if (this.soon !== null) clearTimeout(this.soon);
    this.soon = setTimeout(() => {
      this.soon = null;
      this.running = this.refresh();
    }, SETTLE_MS);
  }

  /** Waits for whatever refresh is in flight. For tests, and for shutting down. */
  settled(): Promise<void> {
    return this.running;
  }

  /** Asks the website to forget what it cached. Never throws: the edit is already saved. */
  async refresh(tag: "menu" | "shop-status" = "menu"): Promise<void> {
    const { STOREFRONT_URL: site, REVALIDATE_SECRET: secret } = this.env;
    if (site === undefined || secret === undefined) {
      this.logger.debug("No storefront address or shared secret, so the website is left to refresh itself");
      return;
    }

    const stop = AbortSignal.timeout(GIVE_UP_MS);
    try {
      const answer = await fetch(`${site}/api/revalidate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Revalidate-Secret": secret },
        body: JSON.stringify({ tag }),
        signal: stop,
      });
      if (!answer.ok) this.logger.warn(`The website answered ${answer.status} to the ${tag} refresh`);
      else this.logger.log(`The website has been told to refresh its ${tag}`);
    } catch (problem) {
      // The website falls back on its own 60-second refresh, so this is not fatal.
      this.logger.warn(`Could not tell the website to refresh: ${problem instanceof Error ? problem.message : "unknown"}`);
    }
  }
}
