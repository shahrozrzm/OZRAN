import "server-only";
import { z } from "zod";
import { Errors } from "@/lib/server/api";
import type { Permission } from "@/lib/auth/permissions";
import { receiptNo, type NumberedReceipt } from "@/lib/finance/receipt-no";
import { serverEnv } from "@/lib/env";
import { staffMessage } from "@/lib/ops/staff";
import { looksLikeSecret } from "./secrets";

export const CATEGORIES = ["account", "wallet", "trading", "token", "launchpad", "copy", "fees", "security", "other"] as const;
export const STATUSES = ["open", "waiting_user", "resolved", "closed"] as const;
export const PRIORITIES = ["normal", "high", "urgent"] as const;
export const bodySchema = z.string().trim().min(5).max(4000);
/** An answer in a ticket: "yes" or "ok" is a full answer, so any text counts. */
export const replySchema = z.string().trim().min(1).max(4000);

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

/** Messages to staff about tickets per hour, for all customers together. The queue itself has no such limit. */
export const STAFF_MESSAGES_PER_HOUR = 20;
const EVENT = { new: "New ticket", reply: "The customer answered in ticket", reopened: "The customer reopened ticket" } as const;

/**
 * Tells staff that a ticket waits for them: its number, category, priority and receipt number and a link, never the
 * customer's name, words or subject. Returns whether a channel took it; the ticket is saved whatever happens here.
 */
export function tellStaff(event: keyof typeof EVENT, t: { id: string; number: number; category: string; priority: string }, receipt?: NumberedReceipt | null): Promise<boolean> {
  return staffMessage("support", STAFF_MESSAGES_PER_HOUR, [
    `${t.priority === "normal" ? "🔵" : "🟠"} OZRAN SUPPORT · ${EVENT[event]} #${t.number}`,
    `category: ${t.category} · priority: ${t.priority}`,
    receipt ? `receipt: ${receiptNo(receipt)}` : null,
    `${serverEnv().appUrl.replace(/\/$/, "")}/app/admin?tab=support&ticket=${t.id}`,
  ]);
}
