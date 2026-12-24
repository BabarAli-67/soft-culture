import { StandardSchemaValidationPipe } from "@nestjs/common";

export class ValidationProblem extends Error {
  override readonly name = "ValidationProblem";

  constructor(readonly errors: { path: string; message: string }[]) {
    super("Validation failed");
  }
}

/**
 * Validates every parameter that declares a schema, and hands the handler the
 * parsed value: `@Body({ schema: cartQuoteRequestSchema }) quote: CartQuoteRequest`.
 */
export const validationPipe = () =>
  new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      new ValidationProblem(
        issues.map((issue) => ({
          path: (issue.path ?? []).map((part) => String(typeof part === "object" ? part.key : part)).join("."),
          message: issue.message,
        })),
      ),
  });
