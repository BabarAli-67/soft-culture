/** Where the shop is, for money and for clock times. Settings carry it from SC-2.1. */
export const TIMEZONE = "Asia/Karachi";

const rupees = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

/** 180000 paisa → "Rs 1,800". Prices are whole rupees on the storefront. */
export function formatPkr(paisa: number): string {
  return `Rs ${rupees.format(Math.round(paisa / 100))}`;
}

const clock = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, hour: "numeric", minute: "2-digit", hour12: true });

/**
 * An instant as the shop's own clock shows it: "8:00am". Fixed to the shop's
 * timezone, so the server and the browser always print the same string.
 */
export function formatShopTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return clock.format(at).replace(/\s?([AP])M$/i, (_, half: string) => half.toLowerCase() + "m");
}
