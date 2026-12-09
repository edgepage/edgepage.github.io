import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

async function loadEsbuild() {
  try {
    return await import("esbuild");
  } catch {
    const rootDir = path.resolve(import.meta.dirname, "..");
    const localCandidates = [
      path.resolve(rootDir, "../../../Code/EdgeRelay/node_modules/esbuild/lib/main.js")
    ];
    for (const candidate of localCandidates) {
      if (fs.existsSync(candidate)) {
        return await import(pathToFileURL(candidate).href);
      }
    }
    const wranglerBin = execFileSync("which", ["wrangler"], { encoding: "utf8" }).trim();
    const realBin = fs.realpathSync(wranglerBin);
    const wranglerRoot = path.resolve(path.dirname(realBin), "..");
    const candidates = [
      path.join(wranglerRoot, "node_modules/esbuild/lib/main.js"),
      path.join(wranglerRoot, "lib/node_modules/wrangler/node_modules/esbuild/lib/main.js")
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return await import(pathToFileURL(candidate).href);
      }
    }
    throw new Error("esbuild not found");
  }
}

const esbuild = await loadEsbuild();
const rootDir = path.resolve(import.meta.dirname, "..");
const outDir = path.join(rootDir, "dist");
fs.mkdirSync(outDir, { recursive: true });

const [jsResult, cssResult] = await Promise.all([
  esbuild.build({
    entryPoints: [path.join(rootDir, "src/ui/app.js")],
    bundle: true,
    write: false,
    format: "iife",
    target: "es2022",
    minify: true,
    legalComments: "none"
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, "src/ui/style.css")],
    bundle: true,
    write: false,
    minify: true,
    legalComments: "none"
  })
]);

const jsCode = jsResult.outputFiles[0].text.replace(/<\/script>/gi, "<\\/script>");
new vm.Script(jsCode);
const cssCode = cssResult.outputFiles[0].text.replace(/<\/style>/gi, "<\\/style>");

const template = fs.readFileSync(path.join(rootDir, "src/ui/index.html"), "utf8");
const html = template
  .replace("<!-- __INLINE_STYLE__ -->", () => `<style>${cssCode}</style>`)
  .replace("<!-- __INLINE_SCRIPT__ -->", () => `<script>${jsCode}</script>`);

const outFile = path.join(outDir, "index.html");
fs.writeFileSync(outFile, html, "utf8");
console.log(`Built ${path.relative(rootDir, outFile)} (${Buffer.byteLength(html)} bytes)`);
