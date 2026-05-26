// Minimal build: esbuild bundles src/main.ts into a single IIFE, then we
// prepend the Tampermonkey userscript header so the resulting .user.js
// is install-ready.
//
// Usage:
//   node build.mjs            one-shot build
//   node build.mjs --watch    rebuild on every src/ change
//
// Output: dist/discord-toolbox.user.js  (committed to the repo).
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;

// pnpm v10 doesn't run esbuild's postinstall by default, which means the
// platform-specific binary symlink in node_modules/@esbuild/<platform>/ is
// missing — and the JS shim then throws. Locate the actual binary in the
// pnpm store and point ESBUILD_BINARY_PATH at it before importing esbuild.
if (!process.env.ESBUILD_BINARY_PATH) {
  try {
    const pnpmDir = resolve(ROOT, "node_modules/.pnpm");
    if (existsSync(pnpmDir)) {
      const match = readdirSync(pnpmDir).find((d) =>
        /^@esbuild\+[^@]+@/.test(d),
      );
      if (match) {
        const inner = readdirSync(
          resolve(pnpmDir, match, "node_modules/@esbuild"),
        )[0];
        if (inner) {
          const bin = resolve(
            pnpmDir,
            match,
            "node_modules/@esbuild",
            inner,
            "bin/esbuild",
          );
          if (existsSync(bin)) process.env.ESBUILD_BINARY_PATH = bin;
        }
      }
    }
  } catch {
    /* fall through — esbuild import will throw with its own message */
  }
}

const { build, context } = await import("esbuild");

const pkg = JSON.parse(
  readFileSync(resolve(ROOT, "package.json"), "utf8"),
);

// The Tampermonkey header. Mirrors the original index.js's metadata block.
// Keep @match / @grant / @run-at / @namespace consistent across releases —
// changing any of them creates a *new* script in Tampermonkey rather than
// upgrading the existing one.
const HEADER = `// ==UserScript==
// @name         Discord Toolbox
// @namespace    https://tampermonkey.net/
// @version      ${pkg.version}
// @description  Web-Scraping Suite : Message Counting, Attachments Extractor, Social Graph
// @author       You
// @match        https://discord.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
`;

const ENTRY = resolve(ROOT, "src/main.ts");
const OUT_FILE = resolve(ROOT, "dist/discord-toolbox.user.js");
const OUT_DIR = dirname(OUT_FILE);

mkdirSync(OUT_DIR, { recursive: true });

// One-shot bundle, then prepend the header.
async function bundleOnce() {
  await build({
    entryPoints: [ENTRY],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    outfile: OUT_FILE,
    legalComments: "none",
    sourcemap: false,
    // Userscripts ship as plain text — minify only marginally helps and hurts
    // readability if a user opens the script in Tampermonkey's editor.
    minify: false,
  });

  const bundled = readFileSync(OUT_FILE, "utf8");
  writeFileSync(OUT_FILE, HEADER + "\n" + bundled);
  const sizeKb = (Buffer.byteLength(HEADER + "\n" + bundled) / 1024).toFixed(1);
  console.log(`✓ ${OUT_FILE.replace(ROOT + "/", "")}  (${sizeKb} KB)`);
}

const watch = process.argv.includes("--watch");

if (watch) {
  // Re-bundle on file change. esbuild's watch mode rewrites OUT_FILE, so we
  // wrap it with a plugin that re-prepends the header after every build.
  const ctx = await context({
    entryPoints: [ENTRY],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    outfile: OUT_FILE,
    legalComments: "none",
    sourcemap: false,
    minify: false,
    plugins: [
      {
        name: "userscript-header",
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length) return;
            const bundled = readFileSync(OUT_FILE, "utf8");
            writeFileSync(OUT_FILE, HEADER + "\n" + bundled);
            const sizeKb = (
              Buffer.byteLength(HEADER + "\n" + bundled) / 1024
            ).toFixed(1);
            const ts = new Date().toLocaleTimeString();
            console.log(`[${ts}] ✓ rebuilt  (${sizeKb} KB)`);
          });
        },
      },
    ],
  });
  await ctx.watch();
  console.log("watching src/ — Ctrl+C to stop");
} else {
  await bundleOnce();
}
