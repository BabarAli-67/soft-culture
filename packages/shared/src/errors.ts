/**
 * Base of every error these rules throw. `code` is stable and safe to branch on
 * or send to a client; `message` is for people and may change.
 */
export abstract class DomainError<Code extends string = string> extends Error {
  readonly code: Code;

  constructor(code: Code, message: string) {
    super(message);
    this.code = code;
  }
}
