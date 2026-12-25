#!/usr/bin/env node
/**
 * Resolves the deploy-time Mainnet switches from repository variables. Safe by default:
 *  - missing or empty  -> "false" (Mainnet stays off; a warning is printed)
 *  - "true" / "false"  -> that value (case and surrounding spaces ignored)
 *  - anything else     -> error, the deploy stops
 *  - LAUNCHPAD_MAINNET=true while ENABLE_MAINNET is false -> error (inconsistent)
 *  - MAINNET_SERVICES names the services that are open on Mainnet, separated by commas. Missing or empty -> none, even
 *    when Mainnet is on; an unknown name -> error. With Mainnet off the list is ignored, not refused: switching Mainnet
 *    off in an emergency must always work.
 *
 * Usage in CI:  eval "$(node scripts/resolve-mainnet-flags.mjs)"
 * (reads RAW_ENABLE_MAINNET, RAW_LAUNCHPAD_MAINNET, RAW_MAINNET_SERVICES)
 * Prints `export NEXT_PUBLIC_ENABLE_MAINNET=...` lines on stdout and a human summary on stderr.
 */

/** @returns {{ value: "true" | "false", defaulted: boolean }} */
export function resolveFlag(name, raw) {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "") return { value: "false", defaulted: true };
  if (v === "true" || v === "false") return { value: v, defaulted: false };
  throw new Error(`${name} must be "true" or "false" (got ${JSON.stringify(String(raw).slice(0, 20))}). Nothing was deployed.`);
}

/** The same list as src/lib/mainnet-services.ts (tests/unit/mainnet-services.test.ts compares them). */
export const SERVICES = ["token-creation", "swaps", "limit-orders", "recurring-buys", "vaults", "copy-following"];

/** @returns {{ value: string[], ignored: boolean }} */
export function resolveServices(raw, mainnetOn) {
  const names = [...new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (!mainnetOn) return { value: [], ignored: names.length > 0 };
  const unknown = names.filter((n) => !SERVICES.includes(n));
  if (unknown.length) throw new Error(`MAINNET_SERVICES has an unknown name (${JSON.stringify(unknown[0].slice(0, 30))}). Known: ${SERVICES.join(", ")}. Nothing was deployed.`);
  if (names.includes("copy-following") && !names.includes("swaps")) throw new Error("MAINNET_SERVICES has copy-following without swaps, but copying a trade is a swap. Nothing was deployed.");
  return { value: SERVICES.filter((s) => names.includes(s)), ignored: false };
}

export function resolveMainnetFlags(env) {
  const mainnet = resolveFlag("ENABLE_MAINNET", env.RAW_ENABLE_MAINNET);
  const launchpad = resolveFlag("LAUNCHPAD_MAINNET", env.RAW_LAUNCHPAD_MAINNET);
  if (launchpad.value === "true" && mainnet.value !== "true") {
    throw new Error("LAUNCHPAD_MAINNET is true but ENABLE_MAINNET is not: set ENABLE_MAINNET=true first. Nothing was deployed.");
  }
  return { mainnet, launchpad, services: resolveServices(env.RAW_MAINNET_SERVICES, mainnet.value === "true") };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  try {
    const { mainnet, launchpad, services } = resolveMainnetFlags(process.env);
    if (mainnet.defaulted) console.error("::warning::Repository variable ENABLE_MAINNET is not set: Mainnet is DISABLED for this deploy (safe default). Set it to true to enable.");
    console.error(`Network selection -> Mainnet: ${mainnet.value === "true" ? "ENABLED" : "DISABLED"}${mainnet.defaulted ? " (default)" : ""}; Launchpad Mainnet: ${launchpad.value === "true" ? "ENABLED" : "DISABLED"}${launchpad.defaulted ? " (default)" : ""}`);
    console.log(`export NEXT_PUBLIC_ENABLE_MAINNET=${mainnet.value}`);
    console.log(`export NEXT_PUBLIC_LAUNCHPAD_MAINNET=${launchpad.value}`);
    if (services.ignored) console.error("::warning::MAINNET_SERVICES is ignored because Mainnet is off.");
    console.error(`Services open on Mainnet: ${services.value.join(", ") || "none"}`);
    console.log(`export NEXT_PUBLIC_MAINNET_SERVICES=${services.value.join(",")}`);
  } catch (e) {
    console.error(`::error::${e.message}`);
    process.exit(1);
  }
}
