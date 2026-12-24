import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig } from "prisma/config";

if (existsSync(".env")) loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  // Prisma runs the seed without a shell, so "&&" does not work here. db:seed builds first.
  migrations: { path: "prisma/migrations", seed: "node dist/database/seed.js" },
  // Only migrations and the seed connect. `prisma generate` runs without a database.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
