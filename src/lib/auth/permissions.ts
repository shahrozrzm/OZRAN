/** Every administrative capability. Roles are sets of these strings (AdminRole/AdminPermission). */
export const PERMISSIONS = [
  "admin.access",
  "admin.users.view",
  "admin.users.manage",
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
  Moderator: {
    description: "Reviews projects and users",
    permissions: ["admin.access", "admin.users.view", "admin.projects.view", "admin.projects.moderate", "admin.audit.view"],
  },
  Finance: {
    description: "Fees and financial reports",
    permissions: ["admin.access", "admin.fees.view", "admin.fees.manage", "admin.reports.view"],
  },
};

export function hasPermission(granted: readonly string[] | undefined, needed: Permission) {
  return !!granted?.includes(needed);
}
