import type { PrismaClient } from "../generated/prisma/client.js";
import { ADD_ON_GROUPS, BRANCH, CATEGORIES, HOURS, SETTINGS } from "./seed-data.js";

const time = (clock: string) => new Date(`1970-01-01T${clock}:00Z`);

/**
 * Adds whatever is missing and never changes a row that exists, so it cannot undo
 * a price the client approved. To apply an edited placeholder, reset the database.
 */
export async function seedCatalogue(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (db) => {
    // Neon's pooled endpoint adds latency to every statement, so give the
    // seed more room than Prisma's 5s default before it gives up.
    // Updating lat/lng on re-seed so delivery keeps working without a DB reset.
    const { id: branchId } = await db.branch.upsert({
      where: { slug: BRANCH.slug },
      create: BRANCH,
      update: { lat: BRANCH.lat, lng: BRANCH.lng },
    });
    await db.shopSettings.upsert({ where: { branchId }, create: { branchId, ...SETTINGS }, update: {} });
    if ((await db.shopHours.count({ where: { branchId } })) === 0) {
      await db.shopHours.createMany({
        data: HOURS.map(({ weekday, opensAt, closesAt }) => ({
          branchId,
          weekday,
          opensAt: time(opensAt),
          closesAt: time(closesAt),
        })),
      });
    }

    const groups: { id: string; name: string }[] = [];
    for (const [sortOrder, { options, ...group }] of ADD_ON_GROUPS.entries()) {
      groups.push(
        (await db.addOnGroup.findFirst({ where: { branchId, name: group.name } })) ??
          (await db.addOnGroup.create({
            data: { branchId, ...group, sortOrder, options: { create: options.map((option, i) => ({ ...option, sortOrder: i })) } },
          })),
      );
    }

    for (const [sortOrder, { slug, name, products }] of CATEGORIES.entries()) {
      const { id: categoryId } = await db.category.upsert({
        where: { branchId_slug: { branchId, slug } },
        create: { branchId, slug, name, sortOrder },
        update: {},
      });

      for (const [position, { addOns, pricePaisa, ...product }] of products.entries()) {
        // A product whose slug was changed is still the same product.
        const known = { OR: [{ slug: product.slug }, { previousSlugs: { has: product.slug } }] };
        if (await db.product.findFirst({ where: { branchId, ...known } })) continue;
        await db.product.create({
          data: {
            branchId,
            categoryId,
            ...product,
            basePricePaisa: pricePaisa,
            sortOrder: position,
            isFeatured: true,
            needsReview: true,
            addOnGroups: {
              create: groups
                .filter(({ name }) => addOns.some((addOn) => addOn === name))
                .map((group, i) => ({ groupId: group.id, sortOrder: i })),
            },
          },
        });
      }
    }
  }, { timeout: 30_000, maxWait: 10_000 });
}
