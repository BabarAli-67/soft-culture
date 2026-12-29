import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

export const CurrentRiderId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest<Request & { riderId?: string }>();
  if (!request.riderId) throw new Error("No rider on the request; is the RiderGuard set?");
  return request.riderId;
});
