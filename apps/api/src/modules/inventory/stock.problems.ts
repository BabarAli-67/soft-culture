import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { type BaseUnit, UNIT_WORDS } from "@sc/shared";

/** The material is not there, or belongs to another branch. */
export class NoSuchMaterialException extends NotFoundException {
  constructor() {
    super({ message: "No such material", members: { code: "NO_SUCH_MATERIAL" } });
  }
}

/** The screen sent an amount in a unit the material does not use. */
export class WrongUnitException extends BadRequestException {
  constructor(expected: BaseUnit, received: BaseUnit) {
    super({
      message: `This material is counted in ${UNIT_WORDS[expected]}, not ${UNIT_WORDS[received]}`,
      members: { code: "WRONG_UNIT", expected, received },
    });
  }
}

/** The amount does not fit the unit: half a cup lid, or a number too big to mean anything. */
export class BadAmountException extends BadRequestException {
  constructor(reason: string) {
    super({ message: reason, members: { code: "BAD_AMOUNT" } });
  }
}

/** Stock cannot move for a material that has been put away. */
export class ArchivedMaterialException extends ConflictException {
  constructor(name: string) {
    super({ message: `"${name}" has been put away. Bring it back before moving its stock`, members: { code: "MATERIAL_ARCHIVED" } });
  }
}
