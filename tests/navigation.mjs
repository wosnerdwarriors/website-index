import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const home = await read("index.html");
const menu = await read("js/navbar.js");

// Cards use longer titles than the menu. The URL must still match exactly,
// including any trailing slash, or the renderer cannot place the card.
const paths = [...menu.matchAll(/\burl:\s*['"](\/[^'"]+)['"]/g)].map(match => match[1]);
const cards = [...home.matchAll(/<a\b[^>]*\bhref="(\/[^"]+)"/g)].map(match => match[1]);
assert.deepEqual(cards, paths, "Keep the homepage cards in the same order as the sidebar");
assert.equal(new Set(paths).size, paths.length, "Duplicate tool in navigation");
assert.deepEqual(paths.slice(0, 3), ["/counter-finder/", "/bear-calc/", "/calculator"]);
for (const path of paths) {
  await access(new URL("." + path.replace(/\/$/, "") + "/index.html", root));
}

const titles = [...menu.matchAll(/\btitle:\s*['"]([^'"]+)['"]/g)].map(match => match[1]);
assert.deepEqual(titles, ["Calculators", "Alliance Tools", "Outdated/WIP", "External Links", "Data Collection"]);
assert.match(home, />About<.*>Available Tools</s);
const source = "https://github.com/wosnerdwarriors";
assert.equal(home.split(`href="${source}"`).length - 1, 2, "Keep the repository card and footer link");
assert.ok(home.includes(`>${source}</a>`), "Show the complete source URL in the footer");
console.log(`Navigation passed for ${paths.length} tools and ${titles.length} groups.`);
