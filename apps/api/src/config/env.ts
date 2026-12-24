import { z } from "zod";

const PLACEHOLDER = "change-me";

const url = (...protocols: string[]) =>
  z
    .string()
    .refine((value) => URL.canParse(value) && protocols.includes(new URL(value).protocol), {
      error: `Expected a URL starting with ${protocols.map((protocol) => `${protocol}//`).join(" or ")}`,
    });

/** Just the site: https://example.com, without a path or a final slash. */
const origin = z.string().refine((value) => URL.canParse(value) && new URL(value).origin === value, {
  error: "Expected an address like https://example.com, without a path or a final slash",
});

/** An empty value in .env counts as not set. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((value) => (typeof value === "string" && !value.trim() ? undefined : value), schema.optional());

/** What JazzCash needs. All of it, or none. */
const JAZZCASH = ["JAZZCASH_MERCHANT_ID", "JAZZCASH_PASSWORD", "JAZZCASH_INTEGRITY_SALT"] as const;
const JAZZCASH_NEEDS = [...JAZZCASH, "API_PUBLIC_URL", "STOREFRONT_URL"] as const;

/** What each other payment company needs. All of a row, or none of it. */
const PROVIDER_NEEDS = [
  { set: ["EASYPAISA_STORE_ID", "EASYPAISA_HASH_KEY"], also: ["API_PUBLIC_URL"] },
  { set: ["SAFEPAY_API_KEY", "SAFEPAY_SECRET_KEY", "SAFEPAY_WEBHOOK_SECRET"], also: ["API_PUBLIC_URL", "STOREFRONT_URL"] },
] as const;

const secret = z.string().min(32, "Expected at least 32 characters");

const envSchema = z
  .object({
    // Required, not defaulted: a server that forgot it would publish the API docs.
    NODE_ENV: z.enum(["development", "test", "production"]),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    DATABASE_URL: url("postgresql:", "postgres:"),
    REDIS_URL: url("redis:", "rediss:"),
    CORS_ORIGINS: z
      .string()
      .transform((list) => list.split(",").map((origin) => origin.trim()).filter(Boolean))
      .pipe(
        z
          .array(z.string().refine((origin) => URL.canParse(origin) && new URL(origin).origin === origin, {
            error: "Expected origins like https://example.com, without a path or a final slash",
          }))
          .min(1),
      ),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    JWT_ACCESS_SECRET: secret,
    JWT_REFRESH_SECRET: secret,
    /** Signs the short-lived pass that opens the live updates for one order (SC-3.7). */
    TRACK_TOKEN_SECRET: secret,
    /** "redis" shares live messages between copies of the API; "memory" is one server only. */
    REALTIME_ADAPTER: z.enum(["redis", "memory"]).default("redis"),
    /** Where the staff panel lives. Only this site may spend an admin session (SC-4.1). */
    ADMIN_ORIGIN: origin,
    /** The first super admin. The seed prints a one-time password for it, once. */
    SEED_ADMIN_EMAIL: optional(z.string().trim().toLowerCase().pipe(z.email())),
    SEED_ADMIN_NAME: optional(z.string().trim().min(1)),
    // Optional: without it the shop still sells for pickup. An empty value counts as not set.
    GOOGLE_MAPS_SERVER_KEY: z.string().trim().optional().transform((key) => key || undefined),
    MAPS_FAILURE_POLICY: z.enum(["FAIL_CLOSED", "STRAIGHT_LINE"]).default("FAIL_CLOSED"),
    PAYMENT_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(1_440).default(30),
    API_PUBLIC_URL: optional(origin),
    STOREFRONT_URL: optional(origin),
    JAZZCASH_MERCHANT_ID: optional(z.string().trim()),
    JAZZCASH_PASSWORD: optional(z.string().trim()),
    JAZZCASH_INTEGRITY_SALT: optional(z.string().trim()),
    JAZZCASH_CHECKOUT_URL: url("https:").default("https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/"),
    EASYPAISA_STORE_ID: optional(z.string().trim()),
    // Exactly 16 characters: it is the key the message is locked with.
    EASYPAISA_HASH_KEY: optional(z.string().length(16, "Expected exactly 16 characters")),
    EASYPAISA_CHECKOUT_URL: url("https:").default("https://easypaystg.easypaisa.com.pk/easypay/Index.jsf"),
    SAFEPAY_API_KEY: optional(z.string().trim()),
    SAFEPAY_SECRET_KEY: optional(z.string().trim()),
    SAFEPAY_WEBHOOK_SECRET: optional(z.string().trim()),
    SAFEPAY_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
    SAFEPAY_CHECKOUT_URL: optional(url("https:")),
    // PAISA sends 1250 for Rs 12.50. Getting this wrong charges 100 times too much or too little.
    SAFEPAY_AMOUNT_UNIT: z.enum(["PAISA", "RUPEE"]).default("PAISA"),
  })
  .superRefine((env, context) => {
    for (const name of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "TRACK_TOKEN_SECRET"] as const) {
      if (env.NODE_ENV === "production" && env[name].startsWith(PLACEHOLDER)) {
        context.addIssue({ code: "custom", path: [name], message: "Still the example value" });
      }
    }
    for (const [names, label] of [[JAZZCASH_NEEDS, "JazzCash"] as const]) {
      if (JAZZCASH.some((name) => env[name])) {
        for (const name of names.filter((name) => !env[name])) context.addIssue({ code: "custom", path: [name], message: `Needed for ${label}` });
      }
    }
    for (const { set, also } of PROVIDER_NEEDS) {
      if (!set.some((name) => env[name])) continue;
      for (const name of [...set, ...also].filter((name) => !env[name])) {
        context.addIssue({ code: "custom", path: [name], message: `Needed for ${set[0].split("_")[0]?.toLowerCase()}` });
      }
    }
  });

export type Env = z.output<typeof envSchema>;

export class InvalidEnvError extends Error {
  override readonly name = "InvalidEnvError";
}

/** Throws an error that names every wrong variable, never its value. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => {
    const name = String(issue.path[0]);
    return `  ${name}: ${source[name] === undefined ? "missing" : issue.message}`;
  });
  throw new InvalidEnvError(`Invalid environment variables (see apps/api/.env.example):\n${[...new Set(lines)].join("\n")}`);
}

/** Injection token for the parsed environment. */
export const ENV = Symbol("ENV");
