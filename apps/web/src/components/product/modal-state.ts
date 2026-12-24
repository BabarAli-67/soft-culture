/**
 * Whether a product modal is holding the page still. The modal is mounted in a
 * parallel slot, so nothing above it in the tree can see it through props, and
 * RouteScrollReset has to know: the address changes, but the page does not.
 */
let open = 0;
let closedAt = 0;

/**
 * Closing is a navigation of its own, and the reset that follows it arrives a
 * frame or two later — after the modal has already let go. This grace period
 * covers that gap, and is far shorter than any deliberate click afterwards.
 */
const SETTLING_MS = 800;

export const isModalOpen = (): boolean => open > 0 || Date.now() - closedAt < SETTLING_MS;

/** Returns the function that marks it closed again. */
export function markModalOpen(): () => void {
  open += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    open = Math.max(0, open - 1);
    if (open === 0) closedAt = Date.now();
  };
}
