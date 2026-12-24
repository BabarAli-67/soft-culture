import type { Env } from "../../../config/env.js";
import type { PaymentProvider } from "../payment-provider.js";
import { EasyPaisa } from "./easypaisa.js";
import { JazzCash } from "./jazzcash.js";
import { Safepay } from "./safepay.js";

/**
 * Every payment company the shop can use. Each one keeps itself switched off until its
 * keys are set, and every one of them passes test/provider-conformance.test.ts.
 */
export const paymentProviders = (env: Env): PaymentProvider[] => [new JazzCash(env), new EasyPaisa(env), new Safepay(env)];

export { EasyPaisa, JazzCash, Safepay };
