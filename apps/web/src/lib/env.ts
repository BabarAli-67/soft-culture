/**
 * Every variable the storefront reads, checked where it is first used so a
 * missing or malformed value fails with its name, never with "undefined/v1/menu".
 * Values that reach the browser must start with NEXT_PUBLIC_ (Next.js inlines
 * only those at build time), so they are read as whole literals, not by lookup.
 */

function origin(name: string, value: string | undefined, fallback?: string): string {
  const raw = value?.trim() || fallback;
  if (!raw || !/^https?:\/\//.test(raw) || !URL.canParse(raw)) {
    throw new Error(
      `${name} is ${raw ? "not a full web address" : "missing"}. Set it to the address of the API, ` +
        "for example http://localhost:4000. To run the site on your own machine, copy apps/web/.env.example to apps/web/.env.",
    );
  }
  return new URL(raw).origin;
}

/**
 * Where the API lives. The server may reach it privately (API_URL, inside the
 * network), while the browser needs the public address (NEXT_PUBLIC_API_URL).
 */
export function apiOrigin(): string {
  const browser = process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined") return origin("NEXT_PUBLIC_API_URL", browser);
  return origin("API_URL", process.env.API_URL, browser);
}

/** A flag is on only when it is exactly "1" or "true". Anything else is off. */
export const isOn = (value: string | undefined): boolean => value === "1" || value?.toLowerCase() === "true";
