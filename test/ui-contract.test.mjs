import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");

test("every getElementById referenced in app.js exists in src/ui/index.html", () => {
  const html = fs.readFileSync(path.join(rootDir, "src/ui/index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(rootDir, "src/ui/app.js"), "utf8");

  const referencedIds = new Set();
  for (const match of appJs.matchAll(/getElementById\(["']([^"']+)["']\)/g)) {
    referencedIds.add(match[1]);
  }
  assert.ok(referencedIds.size > 20);

  for (const id of referencedIds) {
    assert.ok(
      html.includes(`id="${id}"`),
      `Missing id="${id}" in src/ui/index.html`
    );
  }
});
