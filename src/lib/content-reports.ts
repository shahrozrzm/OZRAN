/** What a visitor can report and why (table ContentReport). Shared by the form, the API and the staff list. */
export const REPORT_TARGETS = ["project", "curve", "token"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];
export const REPORT_REASONS = ["scam", "impersonation", "copyright", "illegal", "offensive", "other"] as const;
export const REPORT_STATUSES = ["open", "removed", "rejected"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type ReportAction = "remove" | "reject" | "restore";
