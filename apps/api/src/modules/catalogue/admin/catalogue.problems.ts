import { BadRequestException, ConflictException, HttpException, HttpStatus, NotFoundException } from "@nestjs/common";
import type { BaseUnit } from "@sc/shared";

/** Each carries a `code`, so the screen can tell one refusal from another. */

/** No If-Match header. Saving without saying which version you saw is never allowed. */
export class VersionRequiredException extends HttpException {
  constructor(what: string) {
    super(
      { message: `Send If-Match with the version of the ${what} you are looking at`, members: { code: "VERSION_REQUIRED" } },
      // 428: do it again, this time saying which version you saw.
      HttpStatus.PRECONDITION_REQUIRED,
    );
  }
}

/** Somebody else saved first. The screen should read the row again before trying. */
export class ItemChangedException extends ConflictException {
  constructor(what: string, version: number) {
    super({
      message: `Somebody else changed this ${what} while you had it open. Read it again and try once more`,
      members: { code: "ITEM_CHANGED", version },
    });
  }
}

/** Two things cannot share a web address, or a material a name. */
export class NameTakenException extends ConflictException {
  constructor(field: "slug" | "name", value: string) {
    super({ message: `Another one already uses the ${field} "${value}"`, members: { code: "NAME_TAKEN", field } });
  }
}

/** A recipe line written in a unit the material does not use. */
export class WrongUnitException extends BadRequestException {
  constructor(material: string, asked: BaseUnit, actual: BaseUnit) {
    super({
      message: `${material} is measured in ${actual}, but that line is written in ${asked}`,
      members: { code: "WRONG_UNIT", expected: actual, received: asked },
    });
  }
}

/** A recipe amount the unit does not allow: half a cup lid, a tenth of a milligram. */
export class BadAmountException extends BadRequestException {
  constructor(material: string, why: string) {
    super({ message: `${material}: ${why}`, members: { code: "BAD_AMOUNT" } });
  }
}

/** Something that no longer exists, or never did, at this branch. */
export class MissingException extends NotFoundException {
  constructor(what: string) {
    super({ message: `That ${what} is not here`, members: { code: "NOT_FOUND" } });
  }
}

/** Archiving something that other rows still point at, or using something archived. */
export class StillInUseException extends ConflictException {
  constructor(message: string, members: Record<string, unknown> = {}) {
    super({ message, members: { code: "STILL_IN_USE", ...members } });
  }
}

/** The upload link was used twice, has run out, or the bytes are not what it promised. */
export class BadUploadException extends BadRequestException {
  constructor(message: string, code = "BAD_UPLOAD") {
    super({ message, members: { code } });
  }
}
