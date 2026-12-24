/**
 * The name of the cookie the panel writes for its own proxy. It holds a role
 * and no secret, and proves nothing on its own. Kept in its own file so that
 * proxy.ts does not have to pull in React to learn the name.
 */
export const HINT_COOKIE = "sc_admin_hint";
