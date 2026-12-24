/**
 * The phone number an order was placed with, kept for this tab only. It lets the
 * confirmation page open without asking again, and keeps the number out of the address.
 */
const name = (code: string) => `sc.order.${code}`;

export function rememberPhone(code: string, phone: string): void {
  try {
    window.sessionStorage.setItem(name(code), phone);
  } catch {
    // The page asks for the number instead.
  }
}

export function recallPhone(code: string): string | null {
  try {
    return window.sessionStorage.getItem(name(code));
  } catch {
    return null;
  }
}

const waiting = (code: string) => `sc.order.${code}.cart`;

/** The cart belongs to this order until it is paid for. A failed payment must not cost it. */
export function keepCartUntilPaid(code: string): void {
  try {
    window.sessionStorage.setItem(waiting(code), "1");
  } catch {
    // The cart then stays, which is only untidy.
  }
}

/** True once: when this tab's cart was waiting for this order, and may now be emptied. */
export function releaseCart(code: string): boolean {
  try {
    const held = window.sessionStorage.getItem(waiting(code)) !== null;
    window.sessionStorage.removeItem(waiting(code));
    return held;
  } catch {
    return false;
  }
}
