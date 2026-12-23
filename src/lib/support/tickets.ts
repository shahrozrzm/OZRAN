import "server-only";
import { z } from "zod";
import { Errors } from "@/lib/server/api";
import type { Permission } from "@/lib/auth/permissions";
import { looksLikeSecret } from "./secrets";

export const CATEGORIES = ["account", "wallet", "trading", "token", "launchpad", "copy", "fees", "security", "other"] as const;
export const STATUSES = ["open", "waiting_user", "resolved", "closed"] as const;
export const PRIORITIES = ["normal", "high", "urgent"] as const;
export const bodySchema = z.string().trim().min(5).max(4000);

/** Refuses wallet secrets before anything is stored or logged. The text is not echoed back. */
export function assertNoSecret(...texts: string[]) {
  if (texts.some(looksLikeSecret)) {
    throw Errors.badRequest("This message looks like it contains a seed phrase or private key, so it was not sent or stored. OZRAN staff will never ask for them. If you already shared them anywhere, move your funds to a new wallet now.", { code: "SECRET_DETECTED" });
  }
}

export const STAFF_VIEW = "admin.users.view" as const;
/** Either permission lets staff reply and change a ticket. */
const STAFF_ACT: readonly Permission[] = ["admin.support.manage", "admin.users.manage"];
export const canActOnTickets = (permissions: readonly string[]) => STAFF_ACT.some((p) => permissions.includes(p));
