import { normalizePhone, type OrderType, type PaymentMethod, PhoneError } from "@sc/shared";

export interface Point {
  lat: number;
  lng: number;
}

/** What the customer fills in. */
export interface Details {
  name: string;
  phone: string;
  type: OrderType;
  address: string;
  point: Point | null;
  /** The code from their phone. Null when the shop does not ask for one. */
  code: string | null;
  /** The table number the customer is sitting at, for dine-in only. Null otherwise. */
  tableNumber: string | null;
  /** How many tables the shop has. Used to validate tableNumber. */
  tableCount: number;
}

/** In the order they appear, so the first one wrong is the first to be fixed. */
export const FIELDS = ["name", "phone", "address", "pin", "table", "code"] as const;
export type Field = (typeof FIELDS)[number];
export type FieldErrors = Partial<Record<Field, string>>;

/** What still has to be fixed before an order can be placed. */
export function errorsIn({ name, phone, type, address, point, code, tableNumber, tableCount }: Details): FieldErrors {
  const errors: FieldErrors = {};
  if (!name.trim()) errors.name = "Enter your name.";
  try {
    normalizePhone(phone);
  } catch (error) {
    if (!(error instanceof PhoneError)) throw error;
    errors.phone = error.message;
  }
  if (type === "DELIVERY") {
    if (!address.trim()) errors.address = "Enter the address, with the house or flat number.";
    if (!point) errors.pin = "Show us where to deliver.";
  }
  if (type === "DINE_IN") {
    const n = Number(tableNumber);
    if (!tableNumber || !Number.isInteger(n) || n < 1 || n > tableCount) {
      errors.table = `Enter your table number (1–${tableCount}).`;
    }
  }
  if (code !== null && !/^\d{6}$/.test(code.trim())) errors.code = "Enter the 6 digits we sent to your phone.";
  return errors;
}

/** The number as we store it, once it is one; until then, exactly what was typed. */
export function tidyPhone(typed: string): string {
  try {
    return normalizePhone(typed);
  } catch {
    return typed;
  }
}

export function paymentLabel(method: PaymentMethod, type: OrderType): string {
  switch (method) {
    case "COD":
      return type === "DELIVERY" ? "Cash on delivery" : "Cash at the counter";
    case "JAZZCASH":
      return "JazzCash";
    case "EASYPAISA":
      return "EasyPaisa";
    case "CARD":
      return "Debit or credit card";
  }
}
