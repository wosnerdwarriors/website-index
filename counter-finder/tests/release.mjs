import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {ServerResponse} from "node:http";
import {createCounter} from "../counter.js";
import {setupLink} from "../handoff.js";
import {serveSite, serveData} from "../preview.mjs";

// Check the actual preview handlers without binding either preview port.
async function checkRoute(handler, host, url, status, location) {
  const req = {method: "GET", headers: {host}, url};
  const res = new ServerResponse(req);
  await handler(req, res);
  assert.equal(res.statusCode, status, url);
  assert.equal(res.getHeader("Location"), location, url);
}
const siteHost = "127.0.0.1:8751";
await checkRoute(serveSite, siteHost, "/counter-finder?next=//example.invalid", 302, "http://127.0.0.1:8751/counter-finder/");
await checkRoute(serveSite, siteHost, "/counter-finder/", 200);
for (const path of ["//example.invalid/counter-finder", "/\\example.invalid/counter-finder", "/unknown"]) {
  await checkRoute(serveSite, siteHost, path, 404);
}
await checkRoute(serveData, "127.0.0.1:8752", "/counter-finder", 404);

// Use the checked-out release. This test never falls back to the public data host.
const read = file => readFile(new URL(file, import.meta.url));
const model = JSON.parse(await read("../../config.json")).dataSources.counterFinder;
const release = new URL(model.url);
assert.equal(release.origin, "https://data.wosnerds.com");
assert.match(release.pathname, /^\/data\/counter-finder\/[\w.-]+\/$/);
async function asset(name, integrity) {
  const bytes = await read("../../../wos-data" + release.pathname + name);
  assert.equal("sha256-" + createHash("sha256").update(bytes).digest("base64"), integrity, name);
  return bytes;
}

const catalog = JSON.parse(await asset("catalog.json", model.catalogIntegrity));
assert.equal(catalog.label, "V12.1.SP");
assert.equal(catalog.checkpoint, 62);
assert.equal(catalog.generations.length, 19);
const page = (await read("../index.html")).toString();
for (const id of ["model-guide", "model-results"]) {
  const weights = page.match(new RegExp(`id="${id}" data-weights="([^"]+)"`))?.[1];
  assert.equal(weights, model.weightsIntegrity, `Review ${id} when replacing the weights`);
}
const core = createCounter(catalog);
const wasm = await read("../scorer.wasm");
const weights = await asset("weights.f32", model.weightsIntegrity);
assert.throws(() => core.network(wasm, weights.subarray(4)), /model size/);
const net = core.network(wasm, weights);

// Browser reference values for the editable examples, rounded as in the UI.
const percent = score => (score * 100).toFixed(1);
const solo = core.example();
assert.equal(solo.gen, 7);
assert.equal(solo.solo, true);
assert.equal(solo.vary.joiners, false);
const names = ids => ids.map(id => catalog.heroes[id].name);
for (const march of [solo.mine, solo.other]) {
  assert.deepEqual(names(march.leads), ["Edith", "Gordon", "Bradley"]);
  assert.deepEqual(march.ratio, [50, 20, 30]);
  assert.deepEqual(march.joiners, []);
}
assert.equal(percent(net.prepare(solo)(solo.mine).p), "49.5");
const soloResults = core.search(net, solo);
assert.equal(soloResults.count, 4142);
assert.deepEqual(soloResults.picks.map(pick => percent(pick.p)), ["68.1", "67.0", "66.7", "62.9", "61.4", "59.8"]);
assert.deepEqual(soloResults.picks[0].ratio, [68, 32, 0]);

// Keep the ten-point boundary inclusive even when the current march leads.
const locked = {...solo, vary: {leads: false, joiners: false, ratio: true}};
const boundary = core.search({prepare: () => march => ({
  p: march === solo.mine ? 0.8 : march.ratio[0] === 60 && march.ratio[1] <= 6 ? 0.7 : 0.699,
  margin: 0
})}, locked);
assert.deepEqual(boundary.picks.map(pick => pick.ratio), [[60, 0, 40], [60, 3, 37], [60, 6, 34]]);

const state = core.example(7, false);
const ranked = core.search(net, state);
assert.equal(percent(ranked.current.p), "37.4");
assert.equal(ranked.count, 7378);
assert.equal(percent(ranked.picks[0].p), "97.2");
assert.equal(ranked.picks.length, 6);
assert.ok(new Set(ranked.picks.map(m => m.leads + "|" + [...m.joiners].sort())).size >= 3);
assert.deepEqual(ranked.picks[0].ratio, [67, 32, 1]);

for (const mode of ["fixed", "target"]) {
  const advice = core.advise(net, state, {mode, amount: 50, limit: 100, band: -2});
  assert.equal(advice.rows.length, 12);
  assert.equal(advice.count, 240);
  assert.equal(advice.current.p, ranked.current.p);
}
const pair = core.doubleExample(state);
pair.defending = true;
const defense = core.double(net, pair, true);
assert.equal(defense.count, 1294);
assert.equal(percent(defense.current.p), "31.3");
assert.equal(core.garrison(defense, 0).current.p, defense.current.single);
assert.equal(core.garrison(defense, 100).current.p, defense.current.both);
for (const {gen} of catalog.generations) {
  const example = core.example(gen, false);
  const sequence = core.doubleExample(example);
  for (const march of [example.mine, example.other, sequence.second]) {
    assert.deepEqual(march.ratio, [50, 20, 30]);
    assert.deepEqual(names(march.joiners), Array(4).fill(march === example.other ? "Patrick" : "Jessie"));
  }
  assert.ok(Number.isFinite(net.prepare(example)(example.mine).p));
  assert.ok(Number.isFinite(core.double(net, sequence, false).current.p));
}

// Exact input must survive rounded percentages, repeated searches and export.
const custom = core.example(11, false);
const available = core.options(core.limits(custom));
const stacks = [
  {key:"t12_fc10", counts:[817236, 0, 490876]},
  {key:"t11_fc10", counts:[0, 330078, 7989]},
  {key:"t10_fc7", counts:[1, 1, 1]}
];
assert.throws(() => core.fromRows(stacks, core.options(core.limits(solo))), /generation/);
assert.throws(() => core.fromRows([stacks[0], stacks[0]], available), /one row/);
assert.throws(() => core.fromRows([{key:"t10", counts:[1000, -1, 0]}], available), /whole troop/);
Object.assign(custom.mine, core.fromRows(stacks, available));
assert.deepEqual(custom.mine.ratio, [49.6, 20.1, 30.3]);
assert.equal(custom.mine.total, 1646182);
const score = net.prepare(custom);
const original = score(custom.mine);
const exported = core.payload(custom).attacker;
assert.deepEqual(exported.troops, {infantry:817237, lancer:330079, marksman:498866});
assert.deepEqual(exported.t12_skill_levels, {infantry:24, lancer:0, marksman:24});
assert.deepEqual([...net.side[0].x.slice(31,35)], [1,0,0,1]);
assert.equal(exported.troop_rows.length, 7);
function checkStacks(input, side) {
  const expected = new Uint32Array(input.troops.length);
  for (const {unit, tier, count} of side.troop_rows) {
    const u = ["infantry", "lancer", "marksman"].indexOf(unit);
    const q = catalog.qualities.find(v => v.key === tier);
    expected[u * 126 + q.bin] = count;
    assert.equal(side.troop_composition[unit + "_" + tier], count);
  }
  assert.deepEqual(input.troops, expected);
}
checkStacks(net.side[0], exported);
for (const ratio of [[40,1,59], [100,0,0], [0,0.1,99.9]]) {
  const pick = {...custom.mine, ratio};
  score(pick);
  const side = core.payload(custom, pick).attacker;
  assert.deepEqual(Object.values(side.troops), core.counts(ratio, pick.total));
  assert.equal(side.troop_rows.filter(r => r.tier === "t10_fc7" && r.count === 1).length,
    ratio.filter(Boolean).length);
  checkStacks(net.side[0], side);
}
assert.deepEqual(score(custom.mine), original);
const mixedStats = core.advise(net, custom, {mode:"fixed", amount:50, limit:100, band:-2});
assert.equal(mixedStats.current.p, original.p);
const mixedPair = core.doubleExample(custom);
mixedPair.other = structuredClone(custom.mine);
mixedPair.defending = true;
const mixedSearch = core.double(net, mixedPair, true);
assert.ok(mixedSearch.candidates.every(r => Number.isFinite(r.p ?? r.both)));
assert.equal(mixedSearch.current.single, 1 - net.prepare({...custom,other:custom.mine})(custom.mine).p);

// The optional setup link must fit every supported tier on both sides.
const full = core.fromRows(available.map(q => ({key:q.key, counts:[170000,170000,170000]})), available);
const large = core.payload({...custom, mine:{...custom.mine,...full}, other:{...custom.other,...full}});
const code = new URL(setupLink(large)).hash.split("=")[1];
assert.ok(code.length <= 32768);
assert.deepEqual(JSON.parse(Buffer.from(code,"base64url")), large);
console.log("Counter Finder passed for Gen 1–19, mixed qualities, search, upgrades, double rallies and export.");
