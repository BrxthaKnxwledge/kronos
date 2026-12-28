// Client bundle for the space.
//
// Bundling is owned by the SDK so every space produces an identical
// production-mode React bundle. See @hatch/space-sdk/build for the
// canonical Bun.build() configuration (entrypoint, outdir, NODE_ENV
// define, asset naming, tailwind plugin).

import { buildClient } from "@hatch/space-sdk/build";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The Space builder normally sets this flag. GitHub builds run this script
// directly, so set it here to allow the SDK client build.
process.env.HATCH_SPACES_BUILD_DRIVER ||= "1";

// Clean previously built assets first: hashed filenames change every build,
// and a deploy that only adds files (the old gh-pages flatten-overwrite)
// accumulated orphan bundles that stayed publicly served. The output tree
// must contain exactly this build's files — a clean-tree deploy source.
const distAssets = join(dirname(fileURLToPath(import.meta.url)), "dist", "assets");
await rm(distAssets, { recursive: true, force: true });

await buildClient();

// ---- Build version stamp ---------------------------------------------------
// Shown in the client footer so a served page always says which build it is
// (the static preview previously carried no version label). Source order:
// KRONOS_BUILD_VERSION, CI commit SHA, local git HEAD, package version.
const buildVersion = (() => {
  const fromEnv = process.env.KRONOS_BUILD_VERSION?.trim();
  if (fromEnv) return fromEnv.slice(0, 40);
  const sha = process.env.GITHUB_SHA?.trim();
  if (sha) return sha.slice(0, 7);
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim().slice(0, 40);
  } catch {
    return "unknown";
  }
})();
const builtAt = new Date().toISOString();

// ---- Kronos PWA files (iOS Home Screen + Web Push) -------------------------
// The Space daemon serves index.html at the document base and built files
// only under ./assets/* — a root-level manifest.webmanifest or sw.js 404s
// (see the comment in @hatch/space-sdk/build). So the manifest, icons, and
// service worker are emitted under assets/pwa/ with content-hashed names
// (assets are immutable-cached). The manifest uses relative start_url/scope
// ("../../" from assets/pwa/ = the Space document base), so it works at
// /spaces/v2/<slug>/ and behind a reverse-proxy prefix. The service worker
// is scoped to assets/pwa/; the page is outside that scope, so the client
// subscribes through the registration returned by register() and never
// waits on navigator.serviceWorker.ready.

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, "pwa");
const outDir = join(here, "dist", "assets", "pwa");
const distIndex = join(here, "dist", "index.html");
const MARKER = "<!-- kronos-pwa -->";

const shortHash = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 10);

// L5: clean the PWA output explicitly (not only via the dist/assets wipe
// above, which the SDK build could one day stop needing) so hashed
// manifest/icon/sw files from earlier builds never accumulate or ship.
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const emitHashed = async (sourceName, stem) => {
  const bytes = await readFile(join(srcDir, sourceName));
  const dot = sourceName.lastIndexOf(".");
  const file = `${stem}.${shortHash(bytes)}${sourceName.slice(dot)}`;
  await writeFile(join(outDir, file), bytes);
  return file;
};

const icon180 = await emitHashed("icon-180.png", "apple-touch-icon");
const icon192 = await emitHashed("icon-192.png", "icon-192");
const icon512 = await emitHashed("icon-512.png", "icon-512");
const iconMaskable = await emitHashed("icon-maskable-512.png", "icon-maskable-512");

// Manifest scope/start_url/id are injected here, not hand-kept in the source
// manifest: the manifest is served from assets/pwa/, so "../../" resolves to
// the app root at any mount prefix (Space slug path, Pages subpath, proxy
// prefix). A bare "./" would scope the installed app to assets/pwa/ and the
// page itself would fall outside the scope.
const APP_ROOT_FROM_PWA = "../../";
const manifestText = (await readFile(join(srcDir, "manifest.json"), "utf8"))
  .replaceAll("__ICON_192__", icon192)
  .replaceAll("__ICON_512__", icon512)
  .replaceAll("__ICON_MASKABLE_512__", iconMaskable)
  .replaceAll("__APP_ROOT__", APP_ROOT_FROM_PWA);
const manifestParsed = JSON.parse(manifestText);
if (manifestParsed.scope !== APP_ROOT_FROM_PWA || manifestParsed.start_url !== APP_ROOT_FROM_PWA) {
  throw new Error("manifest scope/start_url injection failed");
}
if (manifestText.includes("__")) throw new Error("manifest has unreplaced placeholders");
// L5: verify icon substitution actually landed — every manifest icon must
// name an emitted hashed file, and each emitted icon must be referenced.
const emittedPwa = new Set(await readdir(outDir));
const manifestIcons = (manifestParsed.icons ?? []).map((icon) => icon.src);
for (const src of manifestIcons) {
  if (!emittedPwa.has(src)) throw new Error(`manifest icon ${src} was not emitted to assets/pwa`);
}
for (const expected of [icon192, icon512, iconMaskable]) {
  if (!manifestIcons.includes(expected)) throw new Error(`emitted icon ${expected} is not referenced by the manifest`);
}
if (!emittedPwa.has(icon180)) {
  throw new Error("apple-touch icon was not emitted to assets/pwa");
}
const manifestBytes = Buffer.from(manifestText, "utf8");
const manifestFile = `manifest.${shortHash(manifestBytes)}.json`;
await writeFile(join(outDir, manifestFile), manifestBytes);

// M19 manifest validation: scope/start_url/id pinned to the app root,
// icons are exactly the emitted hashed files, standalone display.
{
  const emitted = new Set([icon192, icon512, iconMaskable]);
  const icons = Array.isArray(manifestParsed.icons) ? manifestParsed.icons : [];
  if (manifestParsed.id !== APP_ROOT_FROM_PWA || manifestParsed.display !== "standalone") {
    throw new Error("manifest id/display validation failed");
  }
  if (icons.length !== 3 || icons.some((icon) => !emitted.has(icon.src))) {
    throw new Error("manifest icons do not match emitted hashed icons");
  }
}

// M19 offline shell: the service worker precaches the manifest + icons
// (app document is added at install). The precache list and a cache
// version derived from it are injected here; unreplaced placeholders or a
// missing same-origin validation fail the build, not the phone.
const precache = [manifestFile, icon180, icon192, icon512, iconMaskable]
  .map((file) => `./${file}`);
const cacheVersion = shortHash(Buffer.from(precache.join("|"), "utf8"));
const swText = (await readFile(join(srcDir, "sw.js"), "utf8"))
  .replace("/*__KRONOS_PRECACHE__*/[]", JSON.stringify(precache))
  .replace('/*__KRONOS_CACHE_VERSION__*/"dev"', JSON.stringify(cacheVersion));
if (swText.includes("__KRONOS_") || !swText.includes("sameOriginIconUrl")
  || !swText.includes('addEventListener("fetch"')) {
  throw new Error("service worker precache/validation injection failed");
}
const swBytes = Buffer.from(swText, "utf8");
const swFile = `sw.${shortHash(swBytes)}.js`;
await writeFile(join(outDir, swFile), swBytes);
if (!(await readdir(outDir)).includes(swFile)) {
  throw new Error("service worker was not emitted to assets/pwa");
}

const html = await readFile(distIndex, "utf8");
if (!html.includes(MARKER)) {
  throw new Error("client/index.html is missing the kronos-pwa marker");
}
const pwaConfig = JSON.stringify({
  swUrl: `./assets/pwa/${swFile}`,
  scope: "./assets/pwa/",
  iconUrl: `./assets/pwa/${icon192}`,
}).replace(/</g, "\\u003c");
const tags = [
  `<link rel="icon" type="image/png" href="./assets/pwa/${icon192}" />`,
  `<link rel="apple-touch-icon" sizes="180x180" href="./assets/pwa/${icon180}" />`,
  // Manifest fetches omit cookies unless asked otherwise; the Space host
  // requires its session cookie for built assets, so request credentials.
  `<link rel="manifest" href="./assets/pwa/${manifestFile}" crossorigin="use-credentials" />`,
  `<script>window.__KRONOS_PWA__=${pwaConfig};window.__KRONOS_BUILD__=${JSON.stringify({ version: buildVersion, builtAt })};</script>`,
].join("\n    ");
const finalHtml = html.replace(MARKER, tags);
for (const ref of [icon180, icon192, manifestFile, swFile]) {
  if (!finalHtml.includes(ref)) throw new Error(`built index.html does not reference ${ref}`);
}
if (finalHtml.includes(MARKER) || finalHtml.includes("__ICON") || finalHtml.includes("__APP_ROOT__")) {
  throw new Error("built index.html has unreplaced PWA placeholders");
}
await writeFile(distIndex, finalHtml);
// Machine-readable stamp beside index.html for deploy verification.
await writeFile(
  join(here, "dist", "build-stamp.json"),
  JSON.stringify({ version: buildVersion, builtAt }, null, 2) + "\n",
);
console.log(`[build] Kronos client ${buildVersion} built ${builtAt}`);
