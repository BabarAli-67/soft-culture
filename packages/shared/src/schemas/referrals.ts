import { z } from "zod";
import { paisaSchema } from "./common.js";

/** Six Crockford-base32 characters, printed uppercase. */
export const REFERRAL_CODE_LENGTH = 6;
export const referralCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[0-9A-HJKMNP-TV-Z]{6}$/, "Expected a six-character referral code"));

/** Rupees paid to each side, on the friend's first delivered order. */
export const REFERRAL_REWARD_PAISA = 20_000;

export const referralMeSchema = z.object({
  code: z.string(),
  rewardsPaid: z.int().nonnegative(),
  rewardPerSidePaisa: paisaSchema,
});
