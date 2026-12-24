/** The two namespaces and the rooms inside them. Shared by the gateways and the service. */

export const CUSTOMER_NAMESPACE = "customer";
export const STAFF_NAMESPACE = "staff";

/** One room per order. A customer only ever joins the room their pass names. */
export const orderRoom = (code: string) => `order:${code}`;

/** One room per branch, for the counter and the kitchen screen (SC-4.3, SC-4.4). */
export const branchRoom = (branchId: string) => `branch:${branchId}`;

/** The one message either side gets: something moved, ask for the whole state again. */
export const ORDER_UPDATE = "order:update";
