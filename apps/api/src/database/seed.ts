import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { seedCatalogue } from "./seed-catalogue.js";
import { seedRbac, seedSuperAdmin } from "./seed-rbac.js";

/** Run with `npm run db:seed -w @sc/api`. Safe to run again. */
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing (see apps/api/.env.example)");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  await seedCatalogue(prisma);
  await seedRbac(prisma);
  const password = await seedSuperAdmin(prisma, process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || undefined, process.env.SEED_ADMIN_NAME?.trim() || undefined);
  console.log(
    `The database has ${await prisma.category.count()} categories, ${await prisma.product.count()} products, ` +
      `${await prisma.addOnGroup.count()} add-on groups and ${await prisma.addOnOption.count()} options.`,
  );
  console.log(`Roles and rights: ${await prisma.role.count()} roles, ${await prisma.permission.count()} rights, ${await prisma.rolePermission.count()} links.`);
  if (password) {
    console.log("\n  A super admin was created. This password is shown once and is not stored anywhere:\n");
    console.log(`    ${process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase()}\n    ${password}\n`);
    console.log("  Sign in and change it straight away.\n");
  }
} finally {
  await prisma.$disconnect();
}
