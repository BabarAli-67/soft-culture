import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { NotSignedInException } from "./auth.problems.js";
import type { StaffRequest } from "./staff.guard.js";
import type { AccessClaims } from "./tokens.service.js";

/** Who is signed in, as the guard worked it out. Only on routes the guard protects. */
export const CurrentStaff = createParamDecorator((_data: unknown, context: ExecutionContext): AccessClaims => {
  const { staff } = context.switchToHttp().getRequest<StaffRequest>();
  if (!staff) throw new NotSignedInException();
  return staff;
});
