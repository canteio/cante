// Bundles the real @canteio/core plus the playground app for the browser.
// Run: pnpm build && node scripts/build-playground.mjs (tests check it is up to date)
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(`./playground/${path}`, import.meta.url));

await build({
  entryPoints: [here("app.mjs")],
  outfile: process.argv[2] ?? fileURLToPath(new URL("../site/playground/cante.js", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  alias: {
    "node:crypto": here("crypto.mjs"),
    "node:net": here("node-stubs.mjs"),
    "node:https": here("node-stubs.mjs"),
    "node:dns": here("node-stubs.mjs"),
  },
  inject: [here("buffer.mjs")],
  banner: {
    js: "// Built from @canteio/core (MIT) by scripts/build-playground.mjs. Do not edit.\n" +
      "// Includes jose (MIT, Copyright (c) 2018 Filip Skokan, https://github.com/panva/jose).",
  },
});
