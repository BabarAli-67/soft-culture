import type { BaseUnit } from "@sc/shared";
import type { BaseUnit as DbUnit } from "../../../generated/prisma/enums.js";
import { ItemChangedException, VersionRequiredException } from "./catalogue.problems.js";

/** The unit as the database spells it, and as people do. */
export const UNIT_TO_DB: Record<BaseUnit, DbUnit> = { g: "G", ml: "ML", pcs: "PCS" };
export const UNIT_FROM_DB: Record<DbUnit, BaseUnit> = { G: "g", ML: "ml", PCS: "pcs" };

/** Reads the version out of an If-Match header, refusing anything that is not one. */
export function version(header: string | undefined, what: string): number {
  const digits = (header ?? "").replace(/^W\//, "").replace(/"/g, "").trim();
  const parsed = Number(digits);
  if (digits === "" || !Number.isInteger(parsed) || parsed < 1) throw new VersionRequiredException(what);
  return parsed;
}

/** Refuses the save when the row moved on since the screen read it. */
export function assertFresh(what: string, seen: number, now: number): void {
  if (seen !== now) throw new ItemChangedException(what, now);
}

/** A web address made from a name: "Oat Flat White" becomes "oat-flat-white". */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Decimal columns come back as an object; the screens want a plain number. */
export function amountOf(value: { toString(): string }): number {
  return Number(value.toString());
}
