/** Every administrative capability. Roles are sets of these strings (AdminRole/AdminPermission). */
export const PERMISSIONS = [
  "admin.access",
  "admin.users.view",
  "admin.users.manage",
  "admin.support.manage",
  "admin.roles.manage",
  "admin.projects.view",
  "admin.projects.moderate",
  "admin.launches.manage",
  "admin.fees.view",
  "admin.fees.manage",
  "admin.reports.view",
  "admin.settings.manage",
  "admin.audit.view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const DEFAULT_ROLES: Record<string, { description: string; permissions: Permission[] }> = {
  "Super Admin": { description: "Full platform control", permissions: [...PERMISSIONS] },
  // Day-to-day moderation: review projects, answer support tickets, restrict or suspend abusive accounts, read the
  // audit log. Nothing financial, no settings, no roles. Restricting another admin needs admin.roles.manage, which this
  // role does not have (see /api/admin/users/[id]).
  Moderator: {
    description: "Reviews projects, answers support tickets and restricts abusive accounts",
    permissions: ["admin.access", "admin.users.view", "admin.users.manage", "admin.projects.view", "admin.projects.moderate", "admin.audit.view"],
  },
  // Answers tickets and sees the account a ticket belongs to; changes nothing else.
  Support: {
    description: "Answers support tickets",
    permissions: ["admin.access", "admin.users.view", "admin.support.manage"],
  },
  Finance: {
    description: "Fees and financial reports",
    permissions: ["admin.access", "admin.fees.view", "admin.fees.manage", "admin.reports.view"],
  },
};

/**
 * The ready-made roles' permissions, for the admin UI to offer "use preset". A role that already exists in the
 * database is never changed automatically when a preset changes: an admin applies the preset, which is audited.
 * Super Admin is left out because it is kept complete automatically (ensureRole).
 */
export const ROLE_PRESETS: Record<string, Permission[]> = Object.fromEntries(
  Object.entries(DEFAULT_ROLES).filter(([name]) => name !== "Super Admin").map(([name, r]) => [name, r.permissions]),
);

/**
 * Permissions that change something need a sign-in from the last 12 hours, so a cookie stolen or left behind on a device
 * (sessions live for 30 days) cannot change roles, fees or settings. Signing in again means a new wallet signature or a
 * new Google sign-in, with whatever second factor those have. Reading is not affected.
 */
export const ADMIN_FRESH_SIGN_IN_MS = 12 * 60 * 60 * 1000;
export const needsFreshSignIn = (p: Permission, signedInAt: Date, now = Date.now()) =>
  p !== "admin.access" && !p.endsWith(".view") && now - signedInAt.getTime() > ADMIN_FRESH_SIGN_IN_MS;

export function hasPermission(granted: readonly string[] | undefined, needed: Permission) {
  return !!granted?.includes(needed);
}
