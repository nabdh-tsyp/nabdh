// Bundle NABDH Live into ONE self-contained HTML file (works offline, any browser,
// opened straight from a USB stick: no server, no install). Textures and the sky
// (Poly Haven, CC0) are embedded as data URLs.
//   node build.mjs            -> dist/nabdh-live.html
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";

const js = await build({
  entryPoints: ["src/main.js"], bundle: true, minify: true, format: "iife",
  target: "es2020", write: false, legalComments: "none",
});
const font = readFileSync(
  "node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2").toString("base64");
const css = readFileSync("src/styles.css", "utf8")
  .replace("__FONT__", `url(data:font/woff2;base64,${font}) format("woff2")`);

const assets = {};
for (const f of readdirSync("assets/polyhaven")) {
  const mime = f.endsWith(".jpg") ? "image/jpeg" : f.endsWith(".hdr") ? "application/octet-stream" : null;
  if (mime) assets[f.replace(/\.\w+$/, "")] = `data:${mime};base64,${readFileSync(`assets/polyhaven/${f}`).toString("base64")}`;
}
const assetScript = `window.NABDH_ASSETS=${JSON.stringify(assets)};`;

const html = readFileSync("src/index.html", "utf8")
  .replace("/*__CSS__*/", () => css)
  .replace("/*__JS__*/", () => assetScript + "\n" + js.outputFiles[0].text.replace(/<\/script/g, "<\\/script"));

mkdirSync("dist", { recursive: true });
writeFileSync("dist/nabdh-live.html", html);
console.log(`dist/nabdh-live.html  ${(html.length / 1024 / 1024).toFixed(1)} MB`);
