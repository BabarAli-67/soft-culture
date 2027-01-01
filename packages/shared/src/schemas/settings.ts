import { z } from "zod";
import { PAYMENT_METHODS } from "../order-state.js";
import { DEDUCTION_TRIGGERS } from "../stock.js";
import { idSchema, paisaSchema, timestampSchema } from "./common.js";

/** Everything under /v1/admin/settings. Super admin only. */

/** The things a message can be about.  sends them. */
export const MESSAGE_EVENTS = ["order_placed", "order_ready", "order_on_the_way", "order_delivered", "order_cancelled"] as const;
export type MessageEvent = (typeof MESSAGE_EVENTS)[number];

export const MESSAGE_CHANNELS = ["sms", "whatsapp"] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const EVENT_WORDS: Record<MessageEvent, string> = {
  order_placed: "The order was placed",
  order_ready: "The order is ready",
  order_on_the_way: "The order is on its way",
  order_delivered: "The order arrived",
  order_cancelled: "The order was cancelled",
};

/** What a template may put in a message. Anything else in braces is refused. */
export const TEMPLATE_FIELDS = ["code", "name", "total", "eta", "shop", "phone"] as const;

const plainDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected a date like 2026-12-28");
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected a time like 07:00");

/* ------------------------------------------------------------ the brand */

export const brandSchema = z.object({
  branchName: z.string().trim().min(1).max(120),
  brandName: z.string().trim().max(120).nullable().default(null),
  outletAddress: z.string().trim().max(400).nullable().default(null),
  outletPhone: z.string().trim().max(40).nullable().default(null),
  supportEmail: z.email().max(200).nullable().default(null),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lng: z.number().min(-180).max(180).nullable().default(null),
});

/* ----------------------------------------------------------- the hours */

export const hoursRowSchema = z.object({
  /** 1 is Monday, 7 is Sunday. */
  weekday: z.int().min(1).max(7),
  opensAt: clockTime,
  closesAt: clockTime,
});

export const weeklyHoursSchema = z
  .object({ rows: z.array(hoursRowSchema).max(21) })
  .check((context) => {
    for (const [index, row] of context.value.rows.entries()) {
      if (row.closesAt <= row.opensAt) {
        context.issues.push({
          code: "custom" as const,
          path: ["rows", index, "closesAt"],
          message: "The shop cannot close before it opens. For a shift past midnight, write two rows.",
          input: row.closesAt,
        });
      }
    }
  });

/** The switch that beats the weekly hours. */
export const openNowSchema = z.object({
  /** Null puts the shop back on its weekly hours. */
  isOpen: z.boolean().nullable(),
  /** When the switch stops applying. Null means until somebody turns it back. */
  until: timestampSchema.nullable().default(null),
});

export const closureSchema = z.object({
  id: idSchema,
  startsOn: plainDate,
  endsOn: plainDate,
  reason: z.string(),
});

export const closureWriteSchema = z
  .object({
    startsOn: plainDate,
    endsOn: plainDate,
    reason: z.string().trim().min(1).max(200),
  })
  .check((context) => {
    if (context.value.endsOn < context.value.startsOn) {
      context.issues.push({ code: "custom" as const, path: ["endsOn"], message: "The last day comes before the first one.", input: context.value.endsOn });
    }
  });

/* ---------------------------------------------------- money and selling */

export const tradingSchema = z
  .object({
    taxBps: z.int().min(0).max(10_000),
    deliveryRatePaisa: paisaSchema,
    maxRadiusKm: z.number().positive().max(100),
    minDeliveryFeePaisa: paisaSchema.nullable().default(null),
    freeDeliveryOverPaisa: paisaSchema.nullable().default(null),
    paymentMethods: z.array(z.enum(PAYMENT_METHODS)).min(1),
    codCapPaisa: paisaSchema,
    codOtpRequired: z.boolean(),
    prepTargetMinutes: z.int().min(1).max(240),
    activeStations: z.int().min(1).max(20),
    deductionTrigger: z.enum(DEDUCTION_TRIGGERS),
    stockReservePercent: z.int().min(0).max(100),
    /** How many tables the shop has. Zero turns off dine-in. */
    tableCount: z.int().min(0).max(500).default(0),
  })
  .check((context) => {
    const { minDeliveryFeePaisa, freeDeliveryOverPaisa } = context.value;
    if (minDeliveryFeePaisa !== null && freeDeliveryOverPaisa !== null && freeDeliveryOverPaisa === 0) {
      context.issues.push({
        code: "custom" as const,
        path: ["freeDeliveryOverPaisa"],
        message: "Free delivery over nothing means free delivery always. Leave it empty instead.",
        input: freeDeliveryOverPaisa,
      });
    }
  });

/* --------------------------------------------------------- the messages */

export const templateSchema = z.object({
  event: z.enum(MESSAGE_EVENTS),
  channel: z.enum(MESSAGE_CHANNELS),
  body: z.string(),
  isActive: z.boolean(),
});

export const templateWriteSchema = z
  .object({
    event: z.enum(MESSAGE_EVENTS),
    channel: z.enum(MESSAGE_CHANNELS),
    body: z.string().trim().min(1).max(600),
    isActive: z.boolean().default(true),
  })
  .check((context) => {
    for (const found of context.value.body.matchAll(/\{([^}]*)\}/g)) {
      const field = found[1] ?? "";
      if (!(TEMPLATE_FIELDS as readonly string[]).includes(field)) {
        context.issues.push({
          code: "custom" as const,
          path: ["body"],
          message: `There is nothing called {${field}}. Use ${TEMPLATE_FIELDS.map((one) => `{${one}}`).join(", ")}.`,
          input: context.value.body,
        });
      }
    }
  });

/* ------------------------------------------------------- the whole lot */

export const settingsSchema = z.object({
  brand: brandSchema,
  trading: tradingSchema,
  hours: z.array(hoursRowSchema),
  closures: z.array(closureSchema),
  templates: z.array(templateSchema),
  timezone: z.string(),
  currency: z.string(),
  /** The switch, when one is on. */
  openNow: z.object({ isOpen: z.boolean(), until: timestampSchema.nullable() }).nullable(),
});

/** The copy kept on an order, so it is always read with its own rules. */
export const orderSettingsSnapshotSchema = z.object({
  taxBps: z.int(),
  deliveryRatePaisa: z.int(),
  minDeliveryFeePaisa: z.int().nullable(),
  freeDeliveryOverPaisa: z.int().nullable(),
  codCapPaisa: z.int(),
  codOtpRequired: z.boolean(),
  prepTargetMinutes: z.int(),
  currency: z.string(),
  timezone: z.string(),
  brandName: z.string().nullable(),
});

export type Brand = z.infer<typeof brandSchema>;
export type HoursRow = z.infer<typeof hoursRowSchema>;
export type WeeklyHours = z.infer<typeof weeklyHoursSchema>;
export type OpenNow = z.infer<typeof openNowSchema>;
export type Closure = z.infer<typeof closureSchema>;
export type ClosureWrite = z.infer<typeof closureWriteSchema>;
export type Trading = z.infer<typeof tradingSchema>;
export type Template = z.infer<typeof templateSchema>;
export type TemplateWrite = z.infer<typeof templateWriteSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type OrderSettingsSnapshot = z.infer<typeof orderSettingsSnapshotSchema>;
