/**
 * Idempotent seed: creates the built-in admin roles. It does NOT grant them to anyone —
 * Super Admin is granted at sign-in to identities listed in ADMIN_WALLETS / ADMIN_EMAILS.
 * No fees are seeded: with no PlatformFee row a fee is zero.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_ROLES } from "../src/lib/auth/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  for (const [name, def] of Object.entries(DEFAULT_ROLES)) {
    const role = await db.adminRole.upsert({ where: { name }, create: { name, description: def.description }, update: {} });
    await db.adminPermission.createMany({ data: def.permissions.map((permission) => ({ roleId: role.id, permission })), skipDuplicates: true });
    console.log(`role ${name}: ${def.permissions.length} permissions`);
  }
}
main().finally(() => db.$disconnect());
