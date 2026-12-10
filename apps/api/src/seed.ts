/**
 * Idempotent demo-user seed. Run: `pnpm seed` (dev) or automatically in Docker when SEED_DEMO_USERS=true.
 * All demo users share SEED_PASSWORD. This is for local/demo environments only.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import * as bcrypt from "bcryptjs";
import { PrismaClient } from "./generated/prisma/client";

const DEMO_USERS = [
  { email: "manager@example.com", name: "Maya Manager", roles: ["manager"] },
  { email: "expert@example.com", name: "Ethan Expert (App Support)", roles: ["expert"] },
  { email: "reviewer@example.com", name: "Riya Reviewer", roles: ["reviewer"] },
  { email: "consumer@example.com", name: "Chris Consumer", roles: ["consumer"] },
  { email: "admin@example.com", name: "Alex All-Roles", roles: ["manager", "expert", "reviewer", "consumer"] },
];

async function main() {
  const url = process.env.DATABASE_URL;
  const password = process.env.SEED_PASSWORD;
  if (!url) throw new Error("DATABASE_URL is required");
  if (!password || password.length < 12) throw new Error("SEED_PASSWORD (min 12 chars) is required");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const passwordHash = await bcrypt.hash(password, 10);
  for (const u of DEMO_USERS) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, roles: u.roles, passwordHash },
      create: { ...u, passwordHash },
    });
  }
  console.log(`Seeded ${DEMO_USERS.length} demo users`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
