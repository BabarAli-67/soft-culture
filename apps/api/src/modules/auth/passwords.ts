import { randomBytes } from "node:crypto";
import { hash, type Options, verify } from "@node-rs/argon2";

/**
 * argon2id with OWASP's 2024 floor: 19 MiB, three passes, one lane. Raising
 * these later is safe — every stored hash carries the settings it was made
 * with, so old passwords keep working.
 */
const SETTINGS: Options = { algorithm: 2, memoryCost: 19_456, timeCost: 3, parallelism: 1 };

export const hashPassword = (password: string): Promise<string> => hash(password, SETTINGS);

/** False, never a thrown error, when the stored hash is damaged. */
export async function checkPassword(stored: string, password: string): Promise<boolean> {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | null = null;

/**
 * A real hash of a password nobody knows. Checking a sign-in against it when
 * the email belongs to no one costs the same work as a wrong password, so the
 * time taken says nothing about which emails exist.
 */
export const dummyHash = (): Promise<string> => (dummy ??= hashPassword(randomBytes(32).toString("hex")));
