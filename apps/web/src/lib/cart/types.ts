/** One line of the cart, as it is kept in the browser. */
export interface CartLine {
  /** productId + sorted option ids + the tidied note: two identical orders share it. */
  key: string;
  productId: string;
  slug: string;
  name: string;
  imageUrl: string;
  /** Sorted, so the same choices always give the same key. */
  optionIds: string[];
  /** Names and prices as they were when the line was added, for the drawer. */
  options: { id: string; name: string; pricePaisa: number }[];
  unitPricePaisa: number;
  qty: number;
  note: string;
}

/** What a check against the live menu found out about a line. */
export interface LineWarning {
  /** The drink is off the menu, or it or one of its options is unavailable. */
  kind: "GONE" | "SOLD_OUT" | "OPTION_GONE";
  detail?: string;
}

export interface PriceChange {
  fromPaisa: number;
  toPaisa: number;
}

export interface CartState {
  version: 2;
  lines: CartLine[];
  /** Keyed by line key; set when the drawer last checked against the menu. */
  warnings: Record<string, LineWarning>;
  priceChanges: Record<string, PriceChange>;
  /** Price changes the customer has seen and accepted. */
  acknowledged: string[];
  /**
   * A discount code the customer has typed. Kept so it survives a reload, and
   * nothing more: what it is worth is never kept here, because only the server
   * decides that, and it decides again when the order is placed.
   */
  couponCode: string | null;
}
