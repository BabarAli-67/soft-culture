import { Injectable } from "@nestjs/common";
import {
  type AdminMaterial,
  amountProblem,
  amountReason,
  lineCostPaisa,
  type MaterialWrite,
  type RecipeLine,
  type RecipeView,
  tidyAmount,
} from "@sc/shared";
import { PrismaService } from "../../../database/prisma.service.js";
import type { Prisma } from "../../../generated/prisma/client.js";
import { AuditService } from "../../audit/audit.service.js";
import { CatalogueEvents } from "../catalogue.events.js";
import { BadAmountException, MissingException, NameTakenException, StillInUseException, WrongUnitException } from "./catalogue.problems.js";
import type { Hand } from "./admin-catalogue.service.js";
import { amountOf, assertFresh, UNIT_FROM_DB, UNIT_TO_DB } from "./catalogue.support.js";

type MaterialRow = Prisma.RawMaterialGetPayload<{ include: { _count: { select: { recipes: true; addOnParts: true } } } }>;

@Injectable()
export class RecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: CatalogueEvents,
  ) {}

  private async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (branch === null) throw new MissingException("branch");
    return branch.id;
  }

  /* ----------------------------------------------------- raw materials */

  async materials(branch: string, archived: boolean): Promise<{ materials: AdminMaterial[] }> {
    const branchId = await this.branchId(branch);
    const rows = await this.prisma.rawMaterial.findMany({
      where: { branchId, ...(archived ? {} : { isArchived: false }) },
      include: { _count: { select: { recipes: true, addOnParts: true } } },
      orderBy: { name: "asc" },
    });
    return { materials: rows.map(describeMaterial) };
  }

  async addMaterial(branch: string, body: MaterialWrite, hand: Hand): Promise<AdminMaterial> {
    const branchId = await this.branchId(branch);
    await this.freeName(branchId, body.name, null);

    const row = await this.prisma.rawMaterial.create({
      data: {
        branchId,
        name: body.name,
        unit: UNIT_TO_DB[body.unit],
        costPerUnitPaisa: BigInt(body.costPerUnitPaisa),
        lowStockAt: tidyAmount(body.lowStockAt, body.unit).toFixed(3),
        supplier: body.supplier,
      },
      include: { _count: { select: { recipes: true, addOnParts: true } } },
    });

    await this.audit.record({ actorId: hand.staff.userId, action: "inventory.material_added", entity: "raw_material", entityId: row.id, after: { name: row.name, unit: body.unit }, ip: hand.ip });
    return describeMaterial(row);
  }

  async editMaterial(branch: string, id: string, body: MaterialWrite, seen: number, hand: Hand): Promise<AdminMaterial> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.rawMaterial.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("material");
    assertFresh("material", seen, before.version);
    if (body.name !== before.name) await this.freeName(branchId, body.name, id);

    // The unit is what every recipe line was written in, so it cannot change
    // underneath them. Make a new material instead.
    const unit = UNIT_FROM_DB[before.unit];
    if (body.unit !== unit) {
      const lines = await this.timesUsed(branchId, id);
      if (lines > 0) throw new StillInUseException(`${before.name} is in ${lines} recipe${lines === 1 ? "" : "s"} measured in ${unit}, so its unit cannot change`, { unit, lines });
    }

    const row = await this.prisma.rawMaterial.update({
      where: { id },
      data: {
        name: body.name,
        unit: UNIT_TO_DB[body.unit],
        costPerUnitPaisa: BigInt(body.costPerUnitPaisa),
        lowStockAt: tidyAmount(body.lowStockAt, body.unit).toFixed(3),
        supplier: body.supplier,
        version: { increment: 1 },
      },
      include: { _count: { select: { recipes: true, addOnParts: true } } },
    });

    await this.audit.record({
      actorId: hand.staff.userId,
      action: "inventory.material_edited",
      entity: "raw_material",
      entityId: id,
      before: { name: before.name, costPerUnitPaisa: Number(before.costPerUnitPaisa) },
      after: { name: row.name, costPerUnitPaisa: body.costPerUnitPaisa },
      ip: hand.ip,
    });
    return describeMaterial(row);
  }

  async archiveMaterial(branch: string, id: string, archived: boolean, seen: number, hand: Hand): Promise<AdminMaterial> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.rawMaterial.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("material");
    assertFresh("material", seen, before.version);

    if (archived) {
      const lines = await this.timesUsed(branchId, id);
      if (lines > 0) throw new StillInUseException(`${before.name} is still in ${lines} recipe${lines === 1 ? "" : "s"}`, { lines });
    }

    const row = await this.prisma.rawMaterial.update({
      where: { id },
      data: { isArchived: archived, version: { increment: 1 } },
      include: { _count: { select: { recipes: true, addOnParts: true } } },
    });
    await this.audit.record({ actorId: hand.staff.userId, action: archived ? "inventory.material_archived" : "inventory.material_restored", entity: "raw_material", entityId: id, ip: hand.ip });
    return describeMaterial(row);
  }

  private async timesUsed(branchId: string, materialId: string): Promise<number> {
    const [inDrinks, inAddOns] = await Promise.all([
      this.prisma.recipeItem.count({ where: { branchId, materialId } }),
      this.prisma.addOnRecipeDelta.count({ where: { branchId, materialId } }),
    ]);
    return inDrinks + inAddOns;
  }

  private async freeName(branchId: string, name: string, exceptId: string | null): Promise<void> {
    const clash = await this.prisma.rawMaterial.findFirst({ where: { branchId, name, ...(exceptId === null ? {} : { id: { not: exceptId } }) }, select: { id: true } });
    if (clash !== null) throw new NameTakenException("name", name);
  }

  /* ----------------------------------------------------------- recipes */

  async productRecipe(branch: string, productId: string): Promise<RecipeView> {
    const branchId = await this.branchId(branch);
    const product = await this.prisma.product.findFirst({ where: { branchId, id: productId }, select: { name: true } });
    if (product === null) throw new MissingException("drink");
    const lines = await this.prisma.recipeItem.findMany({ where: { branchId, productId }, include: { material: true }, orderBy: { material: { name: "asc" } } });
    return view(productId, product.name, lines);
  }

  async optionRecipe(branch: string, optionId: string): Promise<RecipeView> {
    const branchId = await this.branchId(branch);
    const option = await this.prisma.addOnOption.findFirst({ where: { branchId, id: optionId }, select: { name: true } });
    if (option === null) throw new MissingException("add-on");
    const lines = await this.prisma.addOnRecipeDelta.findMany({ where: { branchId, optionId }, include: { material: true }, orderBy: { material: { name: "asc" } } });
    return view(optionId, option.name, lines);
  }

  /**
   * Saves a whole recipe at once. Every line is checked against its material's
   * own unit first, so a recipe is never half saved: either all of it is right
   * or none of it is written.
   */
  async saveProductRecipe(branch: string, productId: string, lines: readonly RecipeLine[], hand: Hand): Promise<RecipeView> {
    const branchId = await this.branchId(branch);
    const product = await this.prisma.product.findFirst({ where: { branchId, id: productId }, select: { id: true } });
    if (product === null) throw new MissingException("drink");
    const checked = await this.check(branchId, lines, false);

    await this.prisma.$transaction(async (tx) => {
      await tx.recipeItem.deleteMany({ where: { productId } });
      if (checked.length > 0) await tx.recipeItem.createMany({ data: checked.map((line) => ({ branchId, productId, materialId: line.materialId, amount: line.amount.toFixed(3) })) });
    });

    await this.audit.record({ actorId: hand.staff.userId, action: "inventory.recipe_saved", entity: "product", entityId: productId, after: { lines: checked.length }, ip: hand.ip });
    this.events.emit("catalogue.changed", { branchId });
    return this.productRecipe(branch, productId);
  }

  async saveOptionRecipe(branch: string, optionId: string, lines: readonly RecipeLine[], hand: Hand): Promise<RecipeView> {
    const branchId = await this.branchId(branch);
    const option = await this.prisma.addOnOption.findFirst({ where: { branchId, id: optionId }, select: { id: true } });
    if (option === null) throw new MissingException("add-on");
    const checked = await this.check(branchId, lines, true);

    await this.prisma.$transaction(async (tx) => {
      await tx.addOnRecipeDelta.deleteMany({ where: { optionId } });
      if (checked.length > 0) await tx.addOnRecipeDelta.createMany({ data: checked.map((line) => ({ branchId, optionId, materialId: line.materialId, amount: line.amount.toFixed(3) })) });
    });

    await this.audit.record({ actorId: hand.staff.userId, action: "inventory.add_on_recipe_saved", entity: "add_on_option", entityId: optionId, after: { lines: checked.length }, ip: hand.ip });
    this.events.emit("catalogue.changed", { branchId });
    return this.optionRecipe(branch, optionId);
  }

  /**
   * The heart of the recipe editor: every line must name a material of this
   * branch that is still in use, be written in that material's own unit, and
   * hold an amount the unit allows. A drink uses an amount; an add-on may also
   * take one away, which is how oat milk replaces regular milk.
   */
  private async check(branchId: string, lines: readonly RecipeLine[], mayBeNegative: boolean): Promise<{ materialId: string; amount: number }[]> {
    if (lines.length === 0) return [];

    const ids = lines.map((line) => line.materialId);
    if (new Set(ids).size !== ids.length) throw new BadAmountException("This recipe", "the same material is listed twice");

    const materials = await this.prisma.rawMaterial.findMany({ where: { branchId, id: { in: ids } } });
    const byId = new Map(materials.map((material) => [material.id, material]));

    return lines.map((line) => {
      const material = byId.get(line.materialId);
      if (material === undefined) throw new MissingException("material");
      if (material.isArchived) throw new StillInUseException(`${material.name} is archived, so it cannot go in a recipe`);

      const unit = UNIT_FROM_DB[material.unit];
      if (line.unit !== unit) throw new WrongUnitException(material.name, line.unit, unit);

      const problem = amountProblem(line.amount, unit);
      if (problem !== null) throw new BadAmountException(material.name, amountReason(problem, unit));

      const amount = tidyAmount(line.amount, unit);
      if (amount === 0) throw new BadAmountException(material.name, "an amount of nothing changes nothing");
      if (!mayBeNegative && amount < 0) throw new BadAmountException(material.name, "a drink cannot use less than none of something");

      return { materialId: material.id, amount };
    });
  }
}

/* ------------------------------------------------------------- describers */

function describeMaterial(row: MaterialRow): AdminMaterial {
  return {
    id: row.id,
    name: row.name,
    unit: UNIT_FROM_DB[row.unit],
    costPerUnitPaisa: Number(row.costPerUnitPaisa),
    lowStockAt: amountOf(row.lowStockAt),
    supplier: row.supplier,
    isArchived: row.isArchived,
    version: row.version,
    usedBy: row._count.recipes + row._count.addOnParts,
  };
}

interface LineRow {
  materialId: string;
  amount: { toString(): string };
  material: { name: string; unit: keyof typeof UNIT_FROM_DB; costPerUnitPaisa: bigint };
}

function view(ownerId: string, ownerName: string, rows: readonly LineRow[]): RecipeView {
  const lines = rows.map((row) => {
    const amount = amountOf(row.amount);
    return {
      materialId: row.materialId,
      materialName: row.material.name,
      unit: UNIT_FROM_DB[row.material.unit],
      amount,
      costPaisa: lineCostPaisa(amount, Number(row.material.costPerUnitPaisa)),
    };
  });
  return { ownerId, ownerName, lines, totalCostPaisa: lines.reduce((sum, line) => sum + line.costPaisa, 0) };
}
