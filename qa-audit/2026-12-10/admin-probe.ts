/**
 * QA admin probe (LOCAL dev server + LOCAL database only). Signs in throwaway users, grants roles in the local DB
 * with psql, then checks what each role can and cannot do, and that sensitive actions are audited.
 * Usage: DATABASE_URL=<local> npx tsx qa-audit/2026-12-10/admin-probe.ts <out.json>
 */
import nacl from "tweetnacl";
import bs58 from "bs58";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const base = "http://localhost:3000";
const db = process.env.DATABASE_URL!;
if (!/localhost|127\.0\.0\.1/.test(db)) throw new Error("refusing: DATABASE_URL is not local");
const sql = (q: string) => execFileSync("psql", [db, "-tAc", q], { encoding: "utf8" }).trim();
type R = { id: string; area: string; action: string; expected: string; actual: string; status: string };
const out: R[] = [];
const rec = (id: string, action: string, expected: string, actual: string, pass: boolean) => out.push({ id, area: "admin", action, expected, actual, status: pass ? "PASS" : "FAIL" });

async function login() {
  const kp = nacl.sign.keyPair(); const address = bs58.encode(kp.publicKey);
  const c = await (await fetch(base + "/api/auth/wallet/challenge", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ address }) })).json();
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.data.message), kp.secretKey));
  const v = await fetch(base + "/api/auth/wallet/verify", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ address, nonce: c.data.nonce, signature }) });
  const cookie = v.headers.get("set-cookie")!.split(";")[0];
  const userId = sql(`select "userId" from "Wallet" where address='${address}'`);
  return { cookie, userId };
}
const grant = (userId: string, role: string) => sql(`update "User" set "adminRoleId"=(select id from "AdminRole" where name='${role}') where id='${userId}'`);
const call = async (m: string, p: string, cookie: string, body?: unknown) => {
  const r = await fetch(base + p, { method: m, headers: { "Content-Type": "application/json", Origin: base, Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
};

(async () => {
  const SA = await login(); grant(SA.userId, "Super Admin");
  const MOD = await login(); grant(MOD.userId, "Moderator");
  const FIN = await login(); grant(FIN.userId, "Finance");
  const T = await login();
  const gets = ["/api/admin/overview", "/api/admin/users", "/api/admin/projects", "/api/admin/fees", "/api/admin/fees/history", "/api/admin/revenue", "/api/admin/reports?kind=trades", "/api/admin/audit", "/api/admin/errors", "/api/admin/roles"];
  const matrix: Record<string, Record<string, number>> = {};
  for (const [name, u] of Object.entries({ "Super Admin": SA, Moderator: MOD, Finance: FIN, User: T })) {
    matrix[name] = {};
    for (const g of gets) matrix[name][g] = (await call("GET", g, u.cookie)).status;
  }
  fs.writeFileSync(process.argv[2].replace(".json", "-matrix.json"), JSON.stringify(matrix, null, 1));
  const need: Record<string, string[]> = {
    "/api/admin/overview": ["admin.access"], "/api/admin/users": ["admin.users.view"], "/api/admin/projects": ["admin.projects.view"],
    "/api/admin/fees": ["admin.fees.view"], "/api/admin/fees/history": ["admin.fees.view"], "/api/admin/revenue": ["admin.reports.view"],
    "/api/admin/reports?kind=trades": ["admin.reports.view"], "/api/admin/audit": ["admin.audit.view"], "/api/admin/errors": ["admin.audit.view"],
    "/api/admin/roles": ["admin.roles.manage", "admin.users.view"],
  };
  const perms: Record<string, string[]> = {
    "Super Admin": ["admin.access", "admin.users.view", "admin.users.manage", "admin.roles.manage", "admin.projects.view", "admin.projects.moderate", "admin.fees.view", "admin.fees.manage", "admin.reports.view", "admin.audit.view"],
    Moderator: ["admin.access", "admin.users.view", "admin.projects.view", "admin.projects.moderate", "admin.audit.view"],
    Finance: ["admin.access", "admin.fees.view", "admin.fees.manage", "admin.reports.view"], User: [],
  };
  let i = 0;
  for (const [role, row] of Object.entries(matrix)) for (const [path, st] of Object.entries(row)) {
    const allowed = need[path].some((p) => perms[role].includes(p));
    rec(`ADM-${String(++i).padStart(3, "0")}`, `${role}: GET ${path}`, allowed ? "200" : "403", String(st), allowed ? st === 200 : st === 403);
  }
  // Sensitive writes
  const susp = await call("PATCH", `/api/admin/users/${T.userId}`, MOD.cookie, { status: "SUSPENDED", reason: "qa" });
  rec("ADM-W01", "Moderator suspends a user (needs admin.users.manage)", "403", String(susp.status), susp.status === 403);
  const susp2 = await call("PATCH", `/api/admin/users/${T.userId}`, SA.cookie, { status: "RESTRICTED", reason: "qa restricted" });
  rec("ADM-W02", "Super Admin restricts a user", "200", String(susp2.status), susp2.status === 200);
  const tryAct = await call("PATCH", "/api/me/profile", T.cookie, { displayName: "restricted user edit" });
  rec("ADM-W03", "Restricted user edits own profile", "403", String(tryAct.status), tryAct.status === 403);
  await call("PATCH", `/api/admin/users/${T.userId}`, SA.cookie, { status: "SUSPENDED", reason: "qa suspended" });
  const afterSusp = await call("GET", "/api/me", T.cookie);
  rec("ADM-W04", "Suspended user's existing session", "401/403 (session no longer usable)", String(afterSusp.status), afterSusp.status === 401 || afterSusp.status === 403);
  const finFee = await call("PUT", "/api/admin/fees", MOD.cookie, { key: "token_creation", network: "devnet", lamports: "1", enabled: true });
  rec("ADM-W05", "Moderator changes a fee", "403", String(finFee.status), finFee.status === 403);
  const selfEsc = await call("PATCH", `/api/admin/users/${FIN.userId}`, FIN.cookie, { roleId: sql(`select id from "AdminRole" where name='Super Admin'`) });
  rec("ADM-W06", "Finance grants itself Super Admin", "403", String(selfEsc.status), selfEsc.status === 403);
  const audit = sql(`select count(*) from "AuditLog" where "actorId"='${SA.userId}' and action like 'admin.user%'`);
  rec("ADM-W07", "Super Admin user-status changes are audited", ">= 2 AuditLog rows", audit, Number(audit) >= 2);
  const denied = sql(`select count(*) from "AuditLog" where "actorId" in ('${MOD.userId}','${FIN.userId}','${T.userId}') and action='admin.permission_denied'`);
  rec("ADM-W08", "Denied admin attempts are audited", ">= 1 admin.permission_denied rows", denied, Number(denied) >= 1);
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
  const c = (s: string) => out.filter((r) => r.status === s).length;
  console.log(`admin total ${out.length} PASS ${c("PASS")} FAIL ${c("FAIL")}`);
  for (const r of out.filter((r) => r.status !== "PASS")) console.log(r.status, r.id, r.action, "=>", r.actual);
  console.table(matrix);
})().catch((e) => { console.error(e); process.exit(1); });
