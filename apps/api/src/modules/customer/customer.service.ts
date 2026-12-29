import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  type CustomerAddress,
  type CustomerAddressWrite,
  type CustomerMe,
  type CustomerOrderSummary,
  type ReorderLine,
  type ReorderPlan,
  type ReorderProblem,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";

/** Reads from a Prisma OrderItem row's optionsSnapshot JSON. */
interface OptionSnapshot {
  id: string;
  groupId: string | null;
  name: string;
  pricePaisa: number | bigint;
}

/**
 * The My Account screens. Signing in and out lives in CustomerSessionsService;
 * everything else — past orders, saved addresses and order again — is here.
 *
 * The rule throughout: nothing is read or written for a customer the caller
 * cannot prove they are. The guard decides that, from the cookie; here we
 * only answer for the id it gives us.
 */
@Injectable()
export class CustomerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** The signed-in customer themselves. */
  async me(customerId: string): Promise<CustomerMe> {
    const row = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (row === null) throw new NotFoundException("Signed in as nobody");
    return { customerId: row.id, name: row.name, phoneE164: row.phoneE164 };
  }

  /**
   * Takes a phone and a name and either finds the existing customer on that
   * phone at this branch or writes a new one. The name on an existing row is
   * refreshed, since the one on file is only the latest they gave.
   */
  async upsert(branchId: string, phoneE164: string, name: string): Promise<{ id: string }> {
    const row = await this.prisma.customer.upsert({
      where: { branchId_phoneE164: { branchId, phoneE164 } },
      create: { branchId, phoneE164, name },
      update: { name },
      select: { id: true },
    });
    return row;
  }

  /** The id of a branch by its slug. */
  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (branch === null) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /* -------------------------------------------------------- past orders */

  async orders(customerId: string): Promise<{ orders: CustomerOrderSummary[] }> {
    const rows = await this.prisma.order.findMany({
      where: { customerId },
      orderBy: [{ placedAt: "desc" }, { createdAt: "desc" }],
      take: 50,
      include: { items: { select: { nameSnapshot: true, qty: true }, orderBy: { id: "asc" }, take: 5 } },
    });
    const orders = rows.map((row) => ({
      code: row.code,
      type: row.type,
      status: row.status,
      paymentStatus: row.paymentStatus,
      totalPaisa: Number(row.totalPaisa),
      placedAt: row.placedAt === null ? null : row.placedAt.toISOString(),
      itemsPreview: row.items.map((item) => (item.qty === 1 ? item.nameSnapshot : `${item.qty} × ${item.nameSnapshot}`)),
    }));
    return { orders };
  }

  /* --------------------------------------------------- order again */

  /**
   * Walks each line of an old order and works out whether it can be rebuilt
   * today. The drink and its choices are looked up afresh, and the line is
   * rebuilt at today's price. A drink that is no longer sold, a drink that is
   * sold out, or an option that has been retired, is listed in `problems` so
   * the customer sees it — never quietly dropped.
   */
  async reorder(customerId: string, code: string): Promise<ReorderPlan> {
    const order = await this.prisma.order.findFirst({
      where: { code, customerId },
      include: { items: true },
    });
    if (order === null) throw new NotFoundException("No such order");

    const productIds = Array.from(new Set(order.items.map((item) => item.productId)));
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        addOnGroups: {
          include: { group: { include: { options: true } } },
        },
      },
    });
    const byId = new Map(products.map((product) => [product.id, product]));

    const lines: ReorderLine[] = [];
    const problems: ReorderProblem[] = [];

    for (const item of order.items) {
      const product = byId.get(item.productId);
      if (product === undefined || product.isArchived) {
        problems.push({ reason: "GONE", name: item.nameSnapshot });
        continue;
      }
      if (!product.isAvailable) {
        problems.push({ reason: "SOLD_OUT", name: product.name });
        continue;
      }

      const saved = (item.optionsSnapshot as unknown as OptionSnapshot[] | null) ?? [];
      const liveOptions = product.addOnGroups.flatMap((link) => link.group.options);
      const optionIds: string[] = [];
      const options: ReorderLine["options"] = [];
      let optionLost = false;

      for (const old of saved) {
        const live = liveOptions.find((option) => option.id === old.id);
        if (live === undefined || !live.isAvailable || live.isArchived) {
          problems.push({ reason: "OPTION_GONE", name: product.name, detail: old.name });
          optionLost = true;
          break;
        }
        optionIds.push(live.id);
        options.push({ id: live.id, name: live.name, pricePaisa: Number(live.pricePaisa) });
      }
      if (optionLost) continue;

      // Today's base + today's add-ons. The old price is gone; a receipt is forever but the menu moves.
      const unitPricePaisa = Number(product.basePricePaisa) + options.reduce((sum, option) => sum + option.pricePaisa, 0);
      lines.push({
        productId: product.id,
        productSlug: product.slug,
        name: product.name,
        imageUrl: product.imageUrl ?? "",
        optionIds,
        options,
        unitPricePaisa,
        qty: item.qty,
        ...(item.note ? { note: item.note } : {}),
      });
    }

    return { code: order.code, lines, problems };
  }

  /* -------------------------------------------------------- addresses */

  async addresses(customerId: string): Promise<{ addresses: CustomerAddress[] }> {
    const rows = await this.prisma.customerAddress.findMany({
      where: { customerId },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return {
      addresses: rows.map((row) => ({
        id: row.id,
        label: row.label,
        text: row.text,
        lat: Number(row.lat),
        lng: Number(row.lng),
      })),
    };
  }

  async addAddress(customerId: string, body: CustomerAddressWrite): Promise<{ addresses: CustomerAddress[] }> {
    const count = await this.prisma.customerAddress.count({ where: { customerId } });
    // Twenty is more than anyone needs, and keeps a stolen session from filling a table.
    if (count >= 20) throw new ConflictException("Too many addresses saved");
    await this.prisma.customerAddress.create({
      data: { customerId, label: body.label, text: body.text, lat: body.lat, lng: body.lng },
    });
    return this.addresses(customerId);
  }

  async removeAddress(customerId: string, id: string): Promise<{ addresses: CustomerAddress[] }> {
    const { count } = await this.prisma.customerAddress.deleteMany({ where: { id, customerId } });
    if (count === 0) throw new NotFoundException("No such address");
    return this.addresses(customerId);
  }
}

