import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";

/** The cached things this route knows how to throw away. */
const TAGS = ["menu", "shop-status"] as const;
type Tag = (typeof TAGS)[number];

function isTag(value: unknown): value is Tag {
  return typeof value === "string" && (TAGS as readonly string[]).includes(value);
}

/** Compares two secrets without giving away how much of one is right. */
function sameSecret(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

function problem(status: number, title: string): Response {
  return Response.json({ title, status }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * The API calls this after a menu edit, so a new price is on the site at once
 * instead of within the minute the cache would otherwise take. Without the
 * shared secret nothing happens: anyone could otherwise empty the cache over
 * and over and leave the site asking the API for everything.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return problem(503, "This site has no refresh secret set");

  const given = request.headers.get("x-revalidate-secret");
  if (given === null || !sameSecret(given, secret)) return problem(401, "Wrong or missing refresh secret");

  const body: unknown = await request.json().catch(() => ({}));
  const asked = typeof body === "object" && body !== null && "tag" in body ? (body as { tag: unknown }).tag : "menu";
  if (!isTag(asked)) return problem(400, `Unknown tag. Use one of: ${TAGS.join(", ")}`);

  // { expire: 0 } rather than "max": the next visitor waits the moment it takes
  // to read the menu again and sees the new price, instead of being served the
  // old one while it refreshes behind them. A price is worth that moment.
  revalidateTag(asked, { expire: 0 });
  return Response.json({ refreshed: asked, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
