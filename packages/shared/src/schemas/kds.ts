import { z } from "zod";
import { ORDER_TYPES } from "../order-state.js";
import { orderCodeSchema, paisaSchema, timestampSchema } from "./common.js";

/** The kitchen screen: GET /v1/admin/kds/board and the taps on it. */

/** The only three columns the kitchen has. */
export const KDS_COLUMNS = ["PLACED", "PREPARING", "READY"] as const;
export type KdsColumn = (typeof KDS_COLUMNS)[number];

/** How long a tap can be taken back. The screen offers five; the server allows
 *  a little longer, so a slow tablet on a bad connection is not punished. */
export const UNDO_SECONDS = 5;
export const UNDO_GRACE_SECONDS = 15;

export const kdsItemSchema = z.object({
  name: z.string(),
  qty: z.int().min(1),
  addOns: z.array(z.string()),
  /** What the barista was asked for by hand, if anything. */
  note: z.string().nullable(),
});

export const kdsTicketSchema = z.object({
  code: orderCodeSchema,
  type: z.enum(ORDER_TYPES),
  status: z.enum(KDS_COLUMNS),
  /** When the order came in. The age timer counts from here. */
  placedAt: timestampSchema,
  /** When somebody started making it. Null while it is still new. */
  startedAt: timestampSchema.nullable(),
  items: z.array(kdsItemSchema),
  /** Anything the customer asked for about the whole order. */
  notes: z.string().nullable(),
  totalPaisa: paisaSchema,
  version: z.int().min(1),
  /** The slot the customer asked for, if any. */
  scheduledFor: timestampSchema.nullable(),
  /** True while the ticket is held in the "Later" lane, waiting to be released. */
  later: z.boolean(),
});

export const kdsBoardSchema = z.object({
  tickets: z.array(kdsTicketSchema),
  /** The shop's own promise. Amber at this, red at one and a half times it. */
  prepTargetMinutes: z.int().min(1),
  /** The server's clock, so a tablet with the wrong time still ages tickets right. */
  serverTime: timestampSchema,
  /** What the website is currently telling customers to expect. */
  busyEtaMinutes: z.int().nonnegative(),
});

/** Every tap answers with the ticket as it now stands, or nothing when it leaves the board. */
export const kdsTapResponseSchema = z.object({
  ticket: kdsTicketSchema.nullable(),
  /** Until when this tap can still be taken back. */
  undoUntil: timestampSchema.nullable(),
});

export type KdsItem = z.infer<typeof kdsItemSchema>;
export type KdsTicket = z.infer<typeof kdsTicketSchema>;
export type KdsBoard = z.infer<typeof kdsBoardSchema>;
export type KdsTapResponse = z.infer<typeof kdsTapResponseSchema>;
