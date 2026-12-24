import { ForbiddenException, UnauthorizedException } from "@nestjs/common";

/**
 * One answer for every way a sign-in can fail: no such email, wrong password,
 * locked out, or no longer working here. Anything more tells a stranger which
 * emails are real and when an account is locked.
 */
export class SignInFailedException extends UnauthorizedException {
  constructor() {
    super({ message: "Wrong email or password, or the account is not available", members: { code: "SIGN_IN_FAILED" } });
  }
}

/** The access pass is missing, too old, or not ours. */
export class NotSignedInException extends UnauthorizedException {
  constructor() {
    super({ message: "Please sign in again", members: { code: "NOT_SIGNED_IN" } });
  }
}

/** The refresh pass is missing, used up, or was used twice. */
export class SessionEndedException extends UnauthorizedException {
  constructor() {
    super({ message: "Your session has ended. Please sign in again", members: { code: "SESSION_ENDED" } });
  }
}

/** Signed in, but this right is not theirs. */
export class NotAllowedException extends ForbiddenException {
  constructor() {
    super({ message: "You do not have access to this", members: { code: "NOT_ALLOWED" } });
  }
}

/** The request did not come from the admin site. */
export class WrongOriginException extends ForbiddenException {
  constructor() {
    super({ message: "Sign in from the admin site", members: { code: "WRONG_ORIGIN" } });
  }
}
