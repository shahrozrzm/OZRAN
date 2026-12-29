import type { MetadataRoute } from "next";

/**
 * Web app manifest (served at /manifest.webmanifest). Makes OZRAN installable on Android, iOS, ChromeOS and desktop.
 * The installed app is the same website in its own window: no extra permissions, nothing stored beyond what the site already stores.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "OZRAN",
    short_name: "OZRAN",
    description: "Non-custodial Solana platform: markets, scanner, token creator, launchpad, Squads vaults, Jupiter trading and portfolio.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#05060c",
    theme_color: "#05060c",
    categories: ["finance", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Market", url: "/app/market", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Swap", url: "/app/trade", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Token scanner", url: "/app/scanner/token", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Portfolio", url: "/app/portfolio", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
