import { ConflictException } from "@nestjs/common";

/** Each carries a `code`, so the board can tell one refusal from another. */

/** The ticket is not where the screen thought it was, so the tap means nothing. */
export class TicketMovedException extends ConflictException {
  constructor() {
    super({
      message: "This ticket has already moved. The board is reading itself again",
      members: { code: "TICKET_MOVED" },
    });
  }
}

/** Too late, or somebody else's tap, or the ticket has moved on since. */
export class NothingToUndoException extends ConflictException {
  constructor(why: string) {
    super({ message: why, members: { code: "NOTHING_TO_UNDO" } });
  }
}
