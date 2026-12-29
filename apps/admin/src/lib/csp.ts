/**
 * The panel's content security policy, built fresh for every request so each
 * page carries its own nonce. Next puts that nonce on its own scripts by
 * itself, which is what lets inline script be refused outright: an injected
 * `<script>` has no nonce and the browser will not run it.
 *
 * Inline *styles* stay allowed. A nonce cannot cover a style attribute, and the
 * panel's components set styles on elements directly; refusing them would mean
 * rewriting working screens for no gain in safety, since a style attribute
 * cannot run code.
 */
export function policyFor(nonce: string, api: string, development: boolean): string {
  return [
    "default-src 'self'",
    // strict-dynamic lets a script Next loaded load the rest of the bundle.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${api} ${api.replace(/^http/, "ws")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(development ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** A different value every time, and not guessable. */
export const makeNonce = (): string => Buffer.from(crypto.randomUUID()).toString("base64");
