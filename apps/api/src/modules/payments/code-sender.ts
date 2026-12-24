import { Inject, Injectable, Logger } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";

/** How a one-time code reaches a phone. SC-3.6 replaces the stand-in below with WhatsApp or SMS. */
export abstract class CodeSender {
  abstract send(phone: string, code: string): Promise<void>;
}

/**
 * The stand-in. On a developer's computer the code appears in the API's log, without
 * the phone number. In production it refuses, because nobody would receive the code.
 */
@Injectable()
export class LogCodeSender extends CodeSender {
  private readonly logger = new Logger(LogCodeSender.name);

  constructor(@Inject(ENV) private readonly env: Env) {
    super();
  }

  override send(_phone: string, code: string): Promise<void> {
    if (this.env.NODE_ENV === "production") return Promise.reject(new Error("No way to send phone codes is set up yet"));
    this.logger.log(`Development only. The phone code is ${code}`);
    return Promise.resolve();
  }
}
