// Bundle NABDH Live into ONE self-contained HTML file (works offline, any browser,
// opened straight from a USB stick: no server, no install).
//   node build.mjs            -> dist/nabdh-live.html
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const js = await build({
  entryPoints: ["src/main.js"], bundle: true, minify: true, format: "iife",
  target: "es2020", write: false, legalComments: "none",
});
const font = readFileSync(
  "node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2").toString("base64");
const css = readFileSync("src/styles.css", "utf8")
  .replace("__FONT__", `url(data:font/woff2;base64,${font}) format("woff2")`);
const html = readFileSync("src/index.html", "utf8")
  .replace("/*__CSS__*/", () => css)
  .replace("/*__JS__*/", () => js.outputFiles[0].text.replace(/<\/script/g, "<\\/script"));

mkdirSync("dist", { recursive: true });
writeFileSync("dist/nabdh-live.html", html);
console.log(`dist/nabdh-live.html  ${(html.length / 1024).toFixed(0)} KB`);
