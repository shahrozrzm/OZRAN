/**
 * Reports about content and its removal by staff (CR-11), against the real Postgres schema: who may report and decide, what
 * disappears from the site, what stays, that a mistake can be undone within 30 days, and that nothing is kept after that.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";
import type { UploadStore } from "@/lib/server/storage";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ id: null as string | null, permissions: [] as string[] }));
const staff = vi.hoisted(() => ({ sent: [] as string[] }));
const pictures = vi.hoisted(() => ({ store: null as unknown }));
vi.mock("@/lib/server/session", async () => {
  const { Errors } = await import("@/lib/server/api-errors");
  const ctx = () => (who.id ? { user: { id: who.id, status: "ACTIVE" }, permissions: who.permissions, session: { id: "s", createdAt: new Date() } } : null);
  const need = () => { const c = ctx(); if (!c) throw Errors.unauthorized(); return c; };
  return { getSession: vi.fn(async () => ctx()), requireActiveUser: vi.fn(async () => need()), requirePermission: vi.fn(async (p: string) => { const c = need(); if (!who.permissions.includes(p)) throw Errors.forbidden(); return c; }) };
});
const background = vi.hoisted(() => ({ work: [] as Promise<unknown>[] }));
vi.mock("@/lib/server/background", async (original) => {
  const { inBackground } = await original<typeof import("@/lib/server/background")>();
  return { inBackground: (label: string, work: Promise<unknown>) => { background.work.push(work); inBackground(label, work); } };
});
vi.mock("@/lib/ops/alerts", () => ({ sendOps: vi.fn(async (text: string) => { staff.sent.push(text); return true; }) }));
vi.mock("@/lib/server/storage", async (original) => ({ ...(await original<typeof import("@/lib/server/storage")>()), uploadStore: () => pictures.store as UploadStore }));
vi.mock("@/lib/server/token-onchain", () => ({ readMintState: vi.fn(async () => ({ isMutable: true, hasUpdateAuthority: true, updateAuthority: "any" })) }));

const k = () => Keypair.generate().publicKey.toBase58();
const DAY = 86_400_000;

describe.skipIf(!url)("content reports", async () => {
  const { db } = await import("@/lib/server/db");
  const { dbStore, localStore } = await import("@/lib/server/storage");
  const { removeUnusedPictures } = await import("@/lib/server/takedown");
  const { runPrivacyRetention } = await import("@/lib/server/retention");
  const { __resetRateLimits } = await import("@/lib/server/rate-limit");
  const reports = await import("@/app/api/reports/route");
  const queue = await import("@/app/api/admin/content-reports/route");
  const decision = await import("@/app/api/admin/content-reports/[id]/route");
  const picture = await import("@/app/api/uploads/[name]/route");
  const json = await import("@/app/api/tokens/metadata/[id]/route");
  const edit = await import("@/app/api/tokens/[id]/metadata/route");

  const dir = await mkdtemp(path.join(tmpdir(), "ozran-rep-"));
  const STORES = { db: dbStore(), local: localStore(dir) };
  pictures.store = STORES.db;
  const [owner, reporter, moderator] = await Promise.all([0, 1, 2].map(() => db.user.create({ data: {} })));
  const people = [owner.id, reporter.id, moderator.id];
  const names: string[] = [], tokens: string[] = [], metas: string[] = [], curves: string[] = [], targets: string[] = [];
  const as = (id: string | null, ...permissions: string[]) => { who.id = id; who.permissions = permissions; };
  const asModerator = () => as(moderator.id, "admin.projects.view", "admin.projects.moderate");
  const call = async (handler: unknown, method: string, body?: object, params: object = {}, query = "", ip = `198.51.100.${1 + Math.floor(Math.random() * 250)}`) => {
    const res = await (handler as (r: NextRequest, c: object) => Promise<Response>)(new NextRequest(`http://localhost/x${query}`, { method, headers: { "content-type": "application/json", "x-real-ip": ip }, ...(body && { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
    return { status: res.status, body: await res.json() };
  };
  const report = (o: object, ip?: string) => call(reports.POST, "POST", { network: "devnet", reason: "copyright", ...o }, {}, "", ip);
  const decide = (id: string, action: string, note = "The logo belongs to somebody else") => call(decision.PATCH, "PATCH", { action, note }, { id });
  const settle = async () => { while (background.work.length) await Promise.allSettled(background.work.splice(0)); }; // the message goes out after the answer
  const openFor = async (targetId: string) => db.contentReport.findMany({ where: { targetId, status: "open" } });
  const told = async (userId: string) => (await db.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((n) => n.title.split(".")[1]);
  const fetchPicture = (name: string, seen?: string) => picture.GET(new Request(`http://localhost/api/uploads/${name}`, seen ? { headers: { "if-none-match": seen } } : {}), { params: Promise.resolve({ name }) });

  async function upload() {
    const name = `${randomBytes(16).toString("hex")}.png`, bytes = randomBytes(300);
    names.push(name);
    await (pictures.store as UploadStore).put(name, bytes, "image/png");
    return { name, bytes, url: `/api/uploads/${name}` };
  }
  async function token(extra: object = {}) {
    const image = await upload();
    const t = await db.token.create({ data: {
      mint: k(), network: "devnet", program: "SPL_TOKEN", decimals: 6, name: "Copied Brand", symbol: "COPY", creatorId: owner.id, creatorWallet: k(), createSignature: `sig-${randomBytes(8).toString("hex")}`, verifiedAt: new Date(),
      metadata: { create: { name: "Copied Brand", symbol: "COPY", description: "A stolen text", image: image.url, website: "https://example.com", telegram: "https://t.me/example", ...extra } },
    }, include: { metadata: true } });
    tokens.push(t.id); metas.push(t.metadata!.id); targets.push(t.id);
    return { t, image, metadataId: t.metadata!.id };
  }
  async function curve(mint: string, imageUrl: string | null, creator = k()) {
    const c = await db.bondingCurve.create({ data: {
      address: k(), network: "devnet", mint, creator, platformTreasury: k(), decimals: 6, tokenName: "Copied Brand", tokenSymbol: "COPY", imageUrl,
      virtualSol: "1", virtualToken: "1", vs: "1", vt: "1", realSol: "0", realToken: "1", curveSupply: "1", migrationTokens: "1", graduationSol: "1", migrationReserve: "1",
      platformFeeBps: 0, creatorFeeBps: 0, lpMode: "burn", protection: {}, startAt: new Date(), protectionEndAt: new Date(), createdAtChain: new Date(),
    } });
    curves.push(c.id); targets.push(c.id);
    return c;
  }

  beforeEach(async () => {
    await settle();
    staff.sent = []; pictures.store = STORES.db; as(null);
    await db.contentReport.deleteMany({ where: { targetId: { in: targets } } });
    await db.rateLimitBucket.deleteMany({ where: { OR: [{ key: "report-staff" }, { key: { startsWith: "report:" } }] } });
    __resetRateLimits();
    await db.notification.deleteMany({ where: { userId: { in: people } } });
  });
  afterAll(async () => {
    await db.contentReport.deleteMany({ where: { targetId: { in: targets } } });
    await db.bondingCurve.deleteMany({ where: { id: { in: curves } } });
    await db.token.deleteMany({ where: { id: { in: tokens } } });
    await db.tokenMetadata.deleteMany({ where: { id: { in: metas } } });
    await db.project.deleteMany({ where: { id: { in: targets } } });
    await db.upload.deleteMany({ where: { name: { in: names } } });
    await db.removedUpload.deleteMany({ where: { name: { in: names } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
    await db.rateLimitBucket.deleteMany({ where: { OR: [{ key: "report-staff" }, { key: { startsWith: "report:" } }] } });
    await rm(dir, { recursive: true, force: true });
  });

  it("takes a report without an account and tells staff only what kind of report it is", async () => {
    const { t } = await token();
    const r = await report({ type: "token", id: t.mint, details: "My private words about it" });
    expect(r).toMatchObject({ status: 201, body: { data: { received: true } } });
    await settle();
    expect(await openFor(t.id)).toMatchObject([{ targetType: "token", network: "devnet", reason: "copyright", details: "My private words about it", reporterId: null }]);
    expect(staff.sent).toHaveLength(1);
    expect(staff.sent[0]).toContain("OZRAN REPORT · copyright");
    expect(staff.sent[0]).toContain("about: token · devnet");
    expect(staff.sent[0]).toContain("/app/admin?tab=reported");
    for (const hidden of ["private words", "Copied Brand", t.mint]) expect(staff.sent[0]).not.toContain(hidden);
  });

  it("counts an account once, limits one address, and refuses unknown things, wrong reasons and secrets", async () => {
    const { t } = await token();
    as(reporter.id);
    expect((await report({ type: "token", id: t.mint })).status).toBe(201);
    expect((await report({ type: "token", id: t.mint, reason: "scam" })).status).toBe(201); // the same answer, nothing new
    expect(await openFor(t.id)).toHaveLength(1);
    expect((await report({ type: "token", id: k() })).status).toBe(404);
    expect((await report({ type: "token", id: t.mint, reason: "because" })).status).toBe(400);
    expect((await report({ type: "wallet", id: t.mint })).status).toBe(400);
    expect((await report({ type: "token", id: t.mint, details: "legal winner thank year wave sausage worth useful legal winner thank yellow" })).status).toBe(400);
    as(null);
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await report({ type: "token", id: t.mint }, "203.0.113.77")).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it("keeps at most 20 open reports about one thing", async () => {
    const { t } = await token();
    await db.contentReport.createMany({ data: Array.from({ length: 20 }, () => ({ targetType: "token", targetId: t.id, network: "devnet" as const, reason: "scam" })) });
    expect((await report({ type: "token", id: t.mint })).status).toBe(201);
    await settle();
    expect(await openFor(t.id)).toHaveLength(20);
    expect(staff.sent).toHaveLength(0);
  });

  it("only staff with the right permission see and decide reports, and a decision needs a reason", async () => {
    const { t } = await token();
    await report({ type: "token", id: t.mint });
    const [r] = await openFor(t.id);
    expect((await call(queue.GET, "GET")).status).toBe(401);
    as(reporter.id, "admin.users.view");
    expect((await call(queue.GET, "GET")).status).toBe(403);
    as(reporter.id, "admin.projects.view");
    expect((await call(queue.GET, "GET")).status).toBe(200);
    expect((await decide(r.id, "remove")).status).toBe(403);
    asModerator();
    expect((await decide(r.id, "remove", "short")).status).toBe(400);
    expect((await decide("nothing", "remove")).status).toBe(404);
    expect(await openFor(t.id)).toHaveLength(1);
  });

  for (const driver of ["db", "local"] as const) {
    it(`removes a token's texts, links, pictures and place in the lists, and can put them back (pictures in ${driver})`, async () => {
      pictures.store = STORES[driver];
      const { t, image, metadataId } = await token();
      const c = await curve(t.mint, image.url);
      as(reporter.id);
      await report({ type: "token", id: t.mint });
      as(null);
      await report({ type: "curve", id: c.address });
      const tag = (await fetchPicture(image.name)).headers.get("etag")!;
      expect((await fetchPicture(image.name, tag)).status).toBe(304);

      asModerator();
      const listed = (await call(queue.GET, "GET", undefined, {}, "?status=open")).body.data;
      const row = listed.items.find((i: { targetType: string; target: { href: string } }) => i.targetType === "token" && i.target.href.includes(t.mint));
      expect(row).toMatchObject({ reason: "copyright", target: { name: "Copied Brand", image: image.url, text: "A stolen text", link: "https://example.com", off: false } });

      const [r] = await openFor(t.id);
      expect((await decide(r.id, "remove")).body.data).toEqual({ decided: 2 }); // the report about its launch is answered as well
      expect((await decide(r.id, "remove")).status).toBe(409);

      const gone = await db.tokenMetadata.findUniqueOrThrow({ where: { id: metadataId } });
      expect(gone).toMatchObject({ name: "Copied Brand", symbol: "COPY", description: null, image: null, website: null, telegram: null, removedContent: { description: "A stolen text", image: image.url } });
      expect(await db.bondingCurve.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ hidden: true, imageUrl: null });
      expect((await fetchPicture(image.name)).status).toBe(404);
      expect((await fetchPicture(image.name, tag)).status).toBe(404); // a browser that had it learns that it is gone
      const shown = await (await json.GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: metadataId }) })).json();
      expect(shown).toMatchObject({ name: "Copied Brand", symbol: "COPY", description: "", extensions: {} });
      expect(JSON.stringify(shown)).not.toMatch(/stolen|example|uploads/);

      expect(await told(owner.id)).toEqual(["contentRemoved"]);
      expect(await told(reporter.id)).toEqual(["reportRemoved"]);
      const entry = await db.auditLog.findFirstOrThrow({ where: { action: "content.removed", targetId: t.id } });
      expect(entry).toMatchObject({ actorId: moderator.id, severity: "warning", meta: { mint: t.mint, pictures: [image.name], reports: 2, reason: "copyright" } });
      expect(JSON.stringify(entry.meta)).not.toContain("stolen"); // the log is permanent, so it must not hold the removed text

      // The owner cannot fill it again, and a new report about it wakes nobody.
      as(owner.id);
      expect((await call(edit.PATCH, "PATCH", { description: "again" }, { id: t.id })).status).toBe(403);
      staff.sent = [];
      expect((await report({ type: "token", id: t.mint })).status).toBe(201);
      await settle();
      expect(staff.sent).toHaveLength(0);

      asModerator();
      expect((await decide(r.id, "restore", "The owner showed the licence")).status).toBe(200);
      expect(await db.tokenMetadata.findUniqueOrThrow({ where: { id: metadataId } })).toMatchObject({ description: "A stolen text", image: image.url, website: "https://example.com", telegram: "https://t.me/example", removedAt: null, removedContent: null });
      expect(await db.bondingCurve.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ hidden: false, imageUrl: image.url });
      expect(Buffer.from(await (await fetchPicture(image.name)).arrayBuffer()).equals(image.bytes)).toBe(true);
      expect(await db.removedUpload.count({ where: { name: image.name } })).toBe(0);
      expect(await told(owner.id)).toEqual(["contentRemoved", "contentRestored"]);
      expect((await decide(r.id, "restore")).status).toBe(409);
    });
  }

  it("finishes a removal that stopped half-way when staff press again", async () => {
    const { t, image, metadataId } = await token();
    await report({ type: "token", id: t.mint });
    asModerator();
    const [r] = await openFor(t.id);
    pictures.store = { driver: "local", get: async () => { throw new Error("store is down"); } };
    expect((await decide(r.id, "remove")).status).toBe(500);
    expect((await db.tokenMetadata.findUniqueOrThrow({ where: { id: metadataId } })).description).toBeNull(); // hidden first
    expect(await openFor(t.id)).toHaveLength(1); // and still in the queue
    pictures.store = STORES.db;
    expect((await decide(r.id, "remove")).status).toBe(200);
    expect((await fetchPicture(image.name)).status).toBe(404);
    expect(await db.tokenMetadata.findUniqueOrThrow({ where: { id: metadataId } })).toMatchObject({ removedContent: { description: "A stolen text" } });
  });

  it("two decisions at the same moment count once", async () => {
    const { t } = await token();
    as(reporter.id);
    await report({ type: "token", id: t.mint });
    asModerator();
    const [r] = await openFor(t.id);
    const codes = (await Promise.all([decide(r.id, "remove"), decide(r.id, "remove")])).map((x) => x.status).sort();
    expect(codes).toEqual([200, 409]);
    expect(await told(reporter.id)).toEqual(["reportRemoved"]);
    expect(await db.auditLog.count({ where: { action: "content.removed", targetId: t.id } })).toBe(1);
  });

  it("closes a report without a breach and changes nothing", async () => {
    const { t, metadataId, image } = await token();
    as(reporter.id);
    await report({ type: "token", id: t.mint });
    asModerator();
    const [r] = await openFor(t.id);
    expect((await decide(r.id, "reject", "The owner of the logo made this token")).status).toBe(200);
    expect(await db.tokenMetadata.findUniqueOrThrow({ where: { id: metadataId } })).toMatchObject({ description: "A stolen text", removedAt: null });
    expect((await fetchPicture(image.name)).status).toBe(200);
    expect(await told(reporter.id)).toEqual(["reportRejected"]);
    expect(await told(owner.id)).toEqual([]);
    expect(await db.contentReport.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "rejected", handledById: moderator.id });
  });

  it("takes a listed project offline with its pictures; putting it back means a new review", async () => {
    const logo = await upload();
    const p = await db.project.create({ data: { slug: `rep-${randomBytes(4).toString("hex")}`, ownerId: owner.id, name: "Fake Bank", tokenName: "F", tokenSymbol: "F", description: "d", status: "APPROVED", featured: true, network: "mainnet", logoUrl: logo.url } });
    targets.push(p.id);
    expect((await report({ type: "project", id: p.slug, reason: "scam" })).status).toBe(201);
    asModerator();
    const [r] = await openFor(p.id);
    expect(r).toMatchObject({ targetType: "project", network: "mainnet" }); // the project's own network, not what the visitor sent
    expect((await decide(r.id, "remove", "It copies a real bank")).status).toBe(200);
    expect(await db.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "SUSPENDED", featured: false, reviewNote: "It copies a real bank", logoUrl: logo.url });
    expect((await fetchPicture(logo.name)).status).toBe(404);
    expect(await told(owner.id)).toEqual(["projectSuspended"]);
    expect((await report({ type: "project", id: p.slug })).status).toBe(404); // the public no longer sees it
    expect((await decide(r.id, "restore", "The bank confirmed it")).status).toBe(200);
    expect(await db.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "PENDING_REVIEW" });
    expect((await fetchPicture(logo.name)).status).toBe(200);
    expect(await told(owner.id)).toEqual(["projectSuspended", "projectReinstated"]);
  });

  it("hides the launch of a token made elsewhere, found by its mint, and tells the creator's account", async () => {
    const wallet = k();
    await db.wallet.create({ data: { userId: owner.id, address: wallet, verifiedAt: new Date() } });
    const c = await curve(k(), null, wallet);
    expect((await report({ type: "token", id: c.mint, reason: "scam" })).status).toBe(201);
    asModerator();
    const [r] = await openFor(c.id);
    expect(r.targetType).toBe("curve");
    expect((await decide(r.id, "remove", "The name copies another project")).status).toBe(200);
    expect(await db.bondingCurve.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ hidden: true });
    expect(await told(owner.id)).toEqual(["contentRemoved"]);
    expect((await decide(r.id, "restore", "It was the project itself")).status).toBe(200);
    expect(await db.bondingCurve.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ hidden: false });
  });

  it("keeps nothing after 30 days, and then nothing can be put back", async () => {
    const { t, image, metadataId } = await token(), young = await token();
    asModerator();
    for (const x of [t, young.t]) {
      await report({ type: "token", id: x.mint });
      expect((await decide((await openFor(x.id))[0].id, "remove")).status).toBe(200);
    }
    const old = new Date(Date.now() - 31 * DAY);
    const r = await db.contentReport.findFirstOrThrow({ where: { targetId: t.id } });
    await db.contentReport.update({ where: { id: r.id }, data: { handledAt: old } });
    await db.tokenMetadata.update({ where: { id: metadataId }, data: { removedAt: old } });
    await db.removedUpload.update({ where: { name: image.name }, data: { removedAt: old } });
    expect((await runPrivacyRetention()).removed).toBeGreaterThanOrEqual(2);
    expect((await db.tokenMetadata.findUniqueOrThrow({ where: { id: metadataId } })).removedContent).toBeNull();
    expect(await db.removedUpload.findUniqueOrThrow({ where: { name: image.name } })).toMatchObject({ data: null, removedById: moderator.id });
    expect((await db.tokenMetadata.findUniqueOrThrow({ where: { id: young.metadataId } })).removedContent).not.toBeNull();
    expect((await db.removedUpload.findUniqueOrThrow({ where: { name: young.image.name } })).data).not.toBeNull();
    expect((await decide(r.id, "restore")).status).toBe(400);
  });

  it("deletes the pictures a deleted account uploaded, except those something still uses", async () => {
    const left = await db.user.create({ data: { status: "DELETED" } });
    const other = await db.user.create({ data: {} });
    const [unused, used, notDeleted] = [await upload(), await upload(), await upload()];
    const log = (userId: string, name: string) => db.auditLog.create({ data: { action: "upload.image", category: "user", actorId: userId, meta: { name, size: 300, driver: "db" } } });
    await log(left.id, unused.name); await log(left.id, used.name); await log(other.id, notDeleted.name);
    await token({ banner: used.url });
    expect(await removeUnusedPictures()).toBeGreaterThanOrEqual(1);
    const status = async (n: string) => (await fetchPicture(n)).status;
    expect([await status(unused.name), await status(used.name), await status(notDeleted.name)]).toEqual([404, 200, 200]);
    expect(await db.removedUpload.findUniqueOrThrow({ where: { name: unused.name } })).toMatchObject({ data: null });
    expect(await removeUnusedPictures()).toBe(0); // not looked at again
    await db.user.deleteMany({ where: { id: { in: [left.id, other.id] } } });
  });
});
