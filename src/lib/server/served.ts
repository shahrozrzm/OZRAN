import type { UserStatus } from "@/generated/prisma/client";

/**
 * Accounts that jobs still work for. A suspended account cannot sign in to stop anything, so its copy bot, webhooks and
 * alerts wait until it is reinstated (BUG-081); a restricted one can still read and switch off, and keeps its alerts.
 */
export const SERVED: UserStatus[] = ["ACTIVE", "RESTRICTED"];
