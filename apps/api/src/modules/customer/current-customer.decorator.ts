import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

/** The customer id the CustomerGuard put on the request. */
export const CurrentCustomerId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const request = context.switchToHttp().getRequest<Request & { customerId?: string }>();
  if (!request.customerId) throw new Error("CurrentCustomerId used without the CustomerGuard");
  return request.customerId;
});
