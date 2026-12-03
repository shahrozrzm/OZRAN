import "server-only";
import { db } from "./db";

export async function createUser(data: { email?: string; displayName?: string; avatarUrl?: string; emailVerified?: Date }) {
  return db.user.create({
    data: {
      email: data.email?.toLowerCase(),
      emailVerified: data.emailVerified,
      profile: { create: { displayName: data.displayName, avatarUrl: data.avatarUrl } },
      settings: { create: {} },
      watchlists: { create: { name: "Favorites" } },
    },
  });
}

export function publicUser(u: {
  id: string;
  email: string | null;
  username: string | null;
  status: string;
  createdAt: Date;
  profile: { displayName: string | null; avatarUrl: string | null; bio: string | null; verified: boolean } | null;
  wallets: { id: string; address: string; label: string | null; isDefault: boolean; createdAt: Date }[];
  settings: unknown;
}, permissions: string[]) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    status: u.status,
    createdAt: u.createdAt,
    displayName: u.profile?.displayName ?? null,
    avatarUrl: u.profile?.avatarUrl ?? null,
    bio: u.profile?.bio ?? null,
    verified: u.profile?.verified ?? false,
    wallets: u.wallets.map((w) => ({ id: w.id, address: w.address, label: w.label, isDefault: w.isDefault, createdAt: w.createdAt })),
    settings: u.settings,
    permissions,
    isAdmin: permissions.includes("admin.access"),
  };
}
