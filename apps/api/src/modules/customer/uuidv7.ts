import { randomBytes } from "node:crypto";

let lastMs = 0;
let lastTail = 0n;

/**
 * Picks a UUID whose bits begin with the millisecond it was made, so two ids
 * made one after the other compare in the order they were made — which
 * everything that sorts by id, inside Prisma or by hand, relies on.
 * Two ids in the same millisecond are still monotonic: the tail increments
 * rather than being random again, matching Prisma's own v7 generator.
 * Modelled on RFC 9562 section 5.7.
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = randomBytes(16);
  // 48 bits of time, big-endian.
  bytes[0] = (now / 2 ** 40) & 0xff;
  bytes[1] = (now / 2 ** 32) & 0xff;
  bytes[2] = (now >>> 24) & 0xff;
  bytes[3] = (now >>> 16) & 0xff;
  bytes[4] = (now >>> 8) & 0xff;
  bytes[5] = now & 0xff;
  // Version 7 in the top four bits of byte 6.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  // Variant 10 in the top two bits of byte 8.
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  // Within one millisecond, bump the random tail instead of rolling it again,
  // so two ids made back to back still sort in that order.
  let tail = bytes.readBigUInt64BE(8);
  if (now === lastMs && tail <= lastTail) tail = lastTail + 1n;
  lastMs = now;
  lastTail = tail;
  // Keep the variant bits; write the rest back.
  const variant = Number(tail >> 62n) & 0x03;
  bytes.writeBigUInt64BE((tail & 0x3fffffffffffffffn) | (BigInt(variant | 0x02) << 62n), 8);

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
