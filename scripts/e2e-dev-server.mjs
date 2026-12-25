/**
 * The temporary server of the Safari-engine tests (.github/workflows/browser-matrix.yml): `next dev`, started again when
 * it stops by itself. Its bundler can abort in the middle of a run (TEST-2 in docs/OPEN_ISSUES_REGISTER.md, a fault of
 * Next.js reported as vercel/next.js 101091), and then every later test failed with "connection refused". Port 3000 stays
 * open meanwhile and lets requests wait for the new server, so a crash costs the tests running at that moment one retry.
 */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import net from "node:net";

const PORT = 3000, INNER_PORT = 3001, WAIT_MS = 50_000;

function start() {
  spawn("npm", ["run", "dev", "--", "-p", String(INNER_PORT)], { stdio: "inherit" }).on("exit", (code, signal) => {
    console.error(`THE TEST SERVER STOPPED (${signal ?? code}, TEST-2), starting it again`);
    rmSync(".next/dev", { recursive: true, force: true }); // its cache may have been written halfway
    setTimeout(start, 200);
  });
}

function forward(client, until) {
  const server = net.connect(INNER_PORT, "localhost");
  let open = false;
  server.once("connect", () => { open = true; client.pipe(server).pipe(client); });
  server.on("error", () => { if (!open && !client.destroyed && Date.now() < until) setTimeout(forward, 300, client, until); else client.destroy(); });
  server.on("close", () => { if (open) client.destroy(); });
  client.on("close", () => server.destroy());
}

net.createServer((client) => { client.on("error", () => client.destroy()); forward(client, Date.now() + WAIT_MS); }).listen(PORT);
start();
