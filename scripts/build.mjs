import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist");
const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim() ?? "";

if (!apiKey && !process.argv.includes("--allow-no-key")) {
  console.error("Set GOOGLE_MAPS_API_KEY for deployment, or pass --allow-no-key for a local build.");
  process.exit(1);
}

const assets = [
  "LICENSE",
  "app.js",
  "google.js",
  "icon-1024.png",
  "icon-180.png",
  "icon-512.png",
  "icon.svg",
  "index.html",
  "manifest.webmanifest",
  "route-ranking.js",
  "style.css",
  "sw.js",
];

rmSync(output, { recursive: true, force: true });
mkdirSync(output);
for (const asset of assets) {
  copyFileSync(join(root, asset), join(output, asset));
}
writeFileSync(join(output, "config.js"), `window.FLANEUR_GKEY = ${JSON.stringify(apiKey)};\n`);
