import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";
import {runInNewContext} from "node:vm";

// New tools must use the same setting as the homepage, even when they do
// not need the navigation or use their own stylesheet.
const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const pages = ["index.html", "template.html"];
for (const entry of await readdir(root, {withFileTypes: true})) {
  if (!entry.isDirectory() || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
  if ((await readdir(new URL(entry.name + "/", root))).includes("index.html"))
    pages.push(entry.name + "/index.html");
}
for (const page of pages) {
  const html = await read(page);
  assert.equal(html.match(/href="\/css\/darkmode\.css"/g)?.length, 1, page);
  assert.equal(html.match(/src="\/js\/darkmode\.js"/g)?.length, 1, page);
  assert.match(html, /<body\b[^>]*>\s*<script src="\/js\/darkmode\.js">/, page);
}

// Run the actual preference handler with a saved homepage setting.
let dark = false, blocked = false, saved = "on", writes = 0;
const button = new EventTarget(), window = new EventTarget(), document = new EventTarget();
button.setAttribute = (name, value) => { button[name] = value; };
document.createElement = () => button;
document.body = {
  classList: {contains: () => dark, toggle: (name, value) => { assert.equal(name, "dark"); dark = value; }},
  appendChild: node => assert.equal(node, button)
};
const localStorage = {
  getItem(key) { assert.equal(key, "darkMode"); return saved; },
  setItem(key, value) {
    if (blocked) throw Error("Storage blocked");
    assert.equal(key, "darkMode");
    saved = value;
    writes++;
  }
};
runInNewContext(await read("js/darkmode.js"), {document, window, localStorage, Event});
assert.equal(button.id, "darkModeToggle");
assert.equal(dark, true);
assert.match(button.textContent, /Light mode/);
button.dispatchEvent(new Event("click"));
assert.equal(saved, "off");
assert.equal(button["aria-pressed"], "false");
saved = "on";
window.dispatchEvent(Object.assign(new Event("storage"), {key:"darkMode"}));
assert.equal(dark, true);
assert.equal(writes, 1, "Only a user action should write the preference");
blocked = true;
button.dispatchEvent(new Event("click"));
assert.equal(dark, false);
assert.match(button.textContent, /Dark mode/);
console.log("Shared theme passed for " + (pages.length - 1) + " pages and the template.");
