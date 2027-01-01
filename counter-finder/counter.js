import {counts, createTroops} from "./troops.js";

export const counterWindowPoints = 10;
const counterLimit = 6;
const byScore = (a, b) => b.p - a.p || b.margin - a.margin;
const lineupKey = m => m.leads + "|" + [...m.joiners].sort();

// Keep the strongest three distinct lineups when available. Fill the
// remaining places with competitive ratios, skipping near-identical splits.
function recommendations(candidates, current) {
  const ranked = candidates.sort(byScore);
  const floor = Math.max(current.p, ranked[0]?.p ?? 0) - counterWindowPoints / 100 - Number.EPSILON;
  const picks = [], lineups = new Map();
  for (const m of ranked) {
    if (m.p < floor) break;
    const key = lineupKey(m);
    if (lineups.has(key)) continue;
    lineups.set(key, [m.ratio]);
    picks.push(m);
    if (picks.length === 3) break;
  }
  for (const m of ranked) {
    if (m.p < floor || picks.length === counterLimit) break;
    const key = lineupKey(m), splits = lineups.get(key) ?? [];
    if (splits.some(r => r.every((v, i) => Math.abs(v - m.ratio[i]) < 3))) continue;
    splits.push(m.ratio);
    lineups.set(key, splits);
    picks.push(m);
  }
  return picks.sort(byScore);
}

// The same conversion is used for individual forecasts, search and case export.
export function createCounter(catalog) {
  const {heroes, generations, qualities} = catalog;
  const units = ["infantry", "lancer", "marksman"];
  const named = name => heroes.findIndex(h => h && h.name === name);
  const number = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const {quality, fromRows, plan: troopPlan} = createTroops(qualities);
  const allocation = (s, ratio) => troopPlan(s)(ratio);
  const eligible = gen => heroes.flatMap((h, id) => h && h.gen <= gen ? [id] : []);
  // The catalogue orders equivalent passive skills by game hero ID. A lower
  // ID can belong to a later generation. Apply eligibility before choosing it.
  function joinerOptions(gen, excluded = []) {
    const allowed = new Set(eligible(gen).filter(id => !excluded.includes(id)));
    const representative = heroes.map((_, id) => allowed.has(id) ? id : 0);
    for (const group of catalog.joinerGroups) {
      const first = group.find(id => allowed.has(id)) ?? 0;
      for (const id of group) representative[id] = first;
    }
    return {representative, pool: [...allowed].filter(id => representative[id] === id)};
  }
  const limits = s => generations[s.gen - 1]?.phases[s.phase];
  const options = cap => qualities.filter(q => q.tier <= cap.tier && q.fc <= cap.fc);
  const cents = n => Math.round(n * 100);
  const ticks = n => Math.round(n * 10000);
  const widgetLevels = level => heroes.map(h => h?.lead ? level : 0);
  const defendingSide = (state, key) => state.second ? key === "other" :
    key === "mine" ? state.defending : !state.defending;
  const toPoints = n => Math.round(n * 10);
  const sum = a => a.reduce((x, y) => x + y, 0);

  const defaultJoiners = defending => Array(4).fill(named(defending ? "Patrick" : "Jessie"));

  function example(gen = 7, solo = true) {
    const season = generations[gen - 1];
    if (!season) throw Error("Choose a supported generation.");
    const phase = season.phases.length - 1;
    const q = options(season.phases[phase]).at(-1);
    const leads = units.map((_, u) => heroes.findLastIndex(h =>
      h && h.lead && h.unit === u && h.gen === gen));
    const build = {leads, ratio: [50, 20, 30], total: Math.round((85000 + 11250 * gen) * 8 / 10000) * 10000,
      quality: q.key, mix: 0, skill: 24, widgets: widgetLevels(10), strength: 2, shape: 0, stats: season.stats[2][0].slice()};
    const mine = structuredClone(build), other = structuredClone(build);
    mine.joiners = defaultJoiners(false);
    other.joiners = defaultJoiners(true);
    if (solo) for (const march of [mine, other]) {
      march.joiners = [];
      march.total = 85000 + 11250 * gen;
      march.skill = 3;
    }
    return {gen, phase, mine, other, solo, defending: false, vary: {leads: true, joiners: !solo, ratio: true},
      excluded: {leads: [], joiners: []}};
  }

  function doubleExample(single) {
    const state = structuredClone(single);
    if (state.defending) [state.mine, state.other] = [state.other, state.mine];
    return {...state, second: structuredClone(state.mine), members: 8, arrivals: -1, target: "both", doubleShare: 50};
  }

  function validate(state) {
    if (!number(state.gen, 1, generations.length) || !limits(state)) throw Error("Invalid season.");
    if (state.solo && (state.second || state.vary.joiners)) throw Error("Solo requires two marches without joiners.");
    const sides = state.second ? [["First rally", state.mine], ["Second rally", state.second], ["Garrison", state.other]]
      : [["Your march", state.mine], ["Opponent", state.other]];
    for (const [label, s] of sides) {
      const problem = message => { throw Error(label + " · " + message); };
      const available = id => heroes[id] && heroes[id].gen <= state.gen;
      if (s.leads.length !== 3 || !s.leads.every((id, u) =>
        available(id) && heroes[id].unit === u && heroes[id].lead)) problem("Select one lead per troop class.");
      if (state.solo) {
        if (s.joiners.length || s.skill > 3) problem("Solo allows no joiners and up to 3 T12 levels per class.");
      } else if (s.joiners.length !== 4 || !s.joiners.every(available)) problem("Choose four eligible joiners.");
      if (s.ratio.length !== 3 || !s.ratio.every(v => Number.isFinite(v) && v >= 0 && v <= 100 &&
          Math.abs(v * 10 - toPoints(v)) < 1e-6) || sum(s.ratio.map(toPoints)) !== 1000)
        problem("Troop percentages must total 100% in steps of 0.1%.");
      if (!number(s.total, 1000, 10000000)) problem("Enter 1,000 to 10,000,000 troops.");
      const q = quality(s);
      const availableQualities = options(limits(state));
      if (!availableQualities.includes(q) || !q.mixes.includes(s.mix))
        problem("Choose a troop quality available in this generation.");
      if (s.composition) {
        let mix;
        try { mix = fromRows(s.composition, availableQualities); } catch (e) { problem(e.message); }
        if (s.mix || mix.quality !== s.quality) problem("Check the selected troop qualities.");
      }
      if (!number(s.skill, 0, 24) || !Array.isArray(s.widgets) || s.widgets.length !== heroes.length ||
          heroes.some((h, id) => h?.lead && !number(s.widgets[id], 0, 10)))
        problem("Check the skill and widget levels.");
      if (s.stats.length !== 12 || !s.stats.every(n => Number.isFinite(n) && n >= 0 && n <= 10000))
        problem("Enter a value between 0 and 10,000 for each base stat.");
      if (state.second && !allocation(s).amounts[0]) problem("Double rally requires some infantry.");
    }
    if (state.second) {
      if (!number(state.members, 6, 12) || !number(state.arrivals, -1, 5) || !number(state.doubleShare, 0, 100) ||
          !["both", "mine", "second"].includes(state.target)) throw Error("Check the double rally settings.");
      if (quality(state.other).tier === 12 && state.other.skill > state.members * 3)
        throw Error("Garrison · Reduce the T12 skill total to " + state.members * 3 + " or add more members.");
    }
  }

  // A widget's permanent bonuses apply to its lead's class. Active skills
  // for the same stat add together and affect the entire march, even when
  // the lead's own troop class is absent. Joiners never enter this sum.
  function statPlan(s, defending, leads = s.leads) {
    const factors = [10000, 10000, 10000, 10000];
    const bonuses = [];
    for (const id of leads) {
      const level = s.widgets[id], hero = heroes[id];
      for (const b of hero.bonuses[level]) bonuses.push(cents(b));
      const effect = hero.effects[level];
      if (s.joiners.length && effect && effect[0] === Number(defending)) factors[effect[1]] += effect[2];
    }

    // Keep an extra two decimal places internally only when a pasted battle
    // stat lies between two attainable whole hundredths of the base stat.
    // Truncate the multiplied value once, at report precision.
    function value(i, basis = "battle", base = s.stats[i]) {
      const raw = ticks(base);
      if (basis === "base") return Math.floor(raw / 100) / 100;
      const permanent = raw + bonuses[i] * 100;
      if (basis === "permanent") return Math.floor(permanent / 100) / 100;
      return (Math.floor((permanent + 1000000) * factors[i % 4] / 1000000) - 10000) / 100;
    }
    function toBase(i, basis, input) {
      if (basis === "base") return input;
      if (basis === "permanent") return (cents(input) - bonuses[i]) / 100;
      const total = cents(input) + 10000, factor = factors[i % 4];
      const whole = Math.ceil(total * 10000 / factor);
      const exact = Math.floor(whole * factor / 10000) === total
        ? whole * 100 : Math.ceil(total * 1000000 / factor);
      return (exact - (bonuses[i] + 10000) * 100) / 10000;
    }
    return {factors, value, toBase};
  }

  function battleStats(s, defending) {
    const plan = statPlan(s, defending);
    return units.map((_, u) => [0,1,2,3].map(j => plan.value(4*u+j)));
  }

  function sidePayload(s, defending) {
    const {amounts, rows} = allocation(s);
    rows.sort((a, b) => b.q.bin - a.q.bin);
    const values = battleStats(s, defending);
    const side = {troops: {}, troop_rows: [], troop_composition: {}, troop_types: {},
      t12_skill_levels: {}, heroes: {}, joiners: s.joiners.map(id => ({name: heroes[id].name, skill_1: 5})),
      stats: {inf: values[0], lanc: values[1], mark: values[2]}, stat_profile_name: null,
      stat_modifiers: {attack: 0, defense: 0, lethality: 0, health: 0, enemy_attack: 0, enemy_defense: 0},
      pet_modifiers: {attack: 0, defense: 0, lethality: 0, health: 0, enemy_defense: 0, enemy_lethality: 0, enemy_health: 0},
      gareth: 0};
    const extras = [];
    for (const [u, unit] of units.entries()) {
      // The simulator form expects one primary row per class first. Its
      // T12 skill input is attached to that row, so use the highest tier.
      const present = rows.filter(r => r.counts[u]);
      const first = present.shift() ?? rows[0];
      side.troops[unit] = amounts[u];
      side.troop_types[unit] = unit + "_" + first.q.key;
      side.t12_skill_levels[unit] = first.q.tier === 12 && amounts[u] ? s.skill : 0;
      // Both widget contributions are in the exported stats. Leave skill 4 off.
      side.heroes[unit] = {name: heroes[s.leads[u]].name, skills: [5, 5, 5, 0]};
      side.troop_rows.push({id: unit, unit, tier: first.q.key, count: first.counts[u]});
      for (const [i, row] of present.entries()) extras.push({
        id: unit + "-mix" + (i || ""), unit, tier: row.q.key, count: row.counts[u]});
    }
    side.troop_rows.push(...extras);
    for (const row of side.troop_rows)
      side.troop_composition[row.unit + "_" + row.tier] = row.count;
    return side;
  }

  function payload(state, candidate = state.mine) {
    const mine = {...state.mine, leads: candidate.leads, joiners: candidate.joiners,
      ratio: candidate.ratio, stats: candidate.stats ?? state.mine.stats};
    validate({...state, mine});
    const [attack, defense] = defendingSide(state, "mine") ? [state.other, mine] : [mine, state.other];
    return {attacker: sidePayload(attack, false), defender: sidePayload(defense, true), replicates: 1000, rally_mode: !state.solo};
  }

  // Match the V12 feature order. A candidate can change the active leads,
  // joiner skills and stack sizes, while its account and quality mix stay fixed.
  function encoder(s, defending, {ids, x, troops}) {
    const q = quality(s), bins = troops.length / 3, log = Math.log(1001);
    const allocate = troopPlan(s);
    const stats = new Float32Array(12);
    const f = Math.fround;
    let previous;
    x.fill(0);
    ids.fill(0);
    x[15] = Math.log(f(s.total / 200000));
    x.fill(s.joiners.length ? 1 : 0, 17, 22);
    x.fill(1, 22, 31); // Three level-five skills on each lead.
    x.fill(q.tier === 12 ? s.skill / 24 : 0, 31, 35);
    return m => {
      if (!previous || m.leads.some((id, i) => previous[i] !== id)) {
        const plan = statPlan(s, defending, m.leads);
        for (let i = 0; i < 12; i++) stats[i] = Math.log(f(f(100 + f(plan.value(i))) / 1000));
        previous = m.leads.slice();
        x[16] = Math.max(...previous.map(id => heroes[id].gen)) / 10;
        ids.set(previous);
      }
      for (let j = 0; j < m.joiners.length; j++) ids[3 + j] = heroes[m.joiners[j]].support;
      const {amounts, rows} = allocate(m.ratio);
      troops.fill(0);
      x[53] = x[54] = 0;
      for (let u = 0; u < 3; u++) {
        const n = amounts[u];
        let attack = 0, health = 0, t12 = false;
        for (const row of rows) {
          const count = row.counts[u];
          if (!count) continue;
          troops[u * bins + row.q.bin] = count;
          attack += count * row.q.power[u][0];
          health += count * row.q.power[u][1];
          if (row.q.tier === 12) t12 = true;
        }
        if (s.composition) {
          const rank = t12 ? s.skill / 24 : 0;
          if (u === 1) x[32] = x[33] = rank;
          else x[u ? 34 : 31] = rank;
        }
        const k = 4 * u;
        for (let j = k; j < k + 4; j++) x[j] = n ? stats[j] : 0;
        x[12 + u] = n / s.total;
        x[35 + u] = Math.log1p(f(1000 * x[12 + u])) / log;
        x[38 + u] = +(n > 0);
        for (let j = 0; j < 2; j++) {
          const i = 2 * u + j;
          x[41 + i] = n ? Math.log((j ? health : attack) / n) : 0;
          x[47 + i] = f(x[41 + i] + x[k + j]) + x[k + j + 2];
          x[53 + j] += f(x[47 + i] * x[12 + u]);
        }
      }
      x[53] += x[15];
      x[54] += x[15];
      return rows;
    };
  }

  function network(binary, weights) {
    const w = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
    const split = w.weight_bytes();
    if (weights.length !== split + w.double_bytes()) throw Error("Incompatible model size.");
    new Uint8Array(w.memory.buffer, w.weights(), split).set(weights.subarray(0, split));
    new Uint8Array(w.memory.buffer, w.double_weights(), w.double_bytes()).set(weights.subarray(split));
    const side = [0, 1, 2].map(i => ({
      ids: new Uint32Array(w.memory.buffer, w.side(i), 7),
      x: new Float32Array(w.memory.buffer, w.side(i) + 28, 55),
      troops: new Uint32Array(w.memory.buffer, w.side(i) + 4 * (7 + 55), 3 * 126),
    }));
    const out = new Float32Array(w.memory.buffer, w.output(), 2);
    function probability(defending) {
      w.predict();
      const p = out[0];
      if (!Number.isFinite(p)) throw Error("The model returned an invalid score.");
      return defending ? 1 - p : p;
    }
    function prepare(state) {
      validate(state);
      const a = +state.defending, b = 1 - a;
      const update = encoder(state.mine, a === 1, side[a]);
      encoder(state.other, b === 1, side[b])(state.other);
      w.encode(b);
      return m => {
        update(m);
        w.encode(a);
        const p = probability(a);
        const margin = out[1];
        if (!Number.isFinite(margin)) throw Error("The model returned an invalid margin.");
        return {p, margin: a ? -margin : margin};
      };
    }

    // The target search scores the same opponents many times. Project each
    // once, then swap their full input and projection into the opposite slot.
    function compare(state, opponents) {
      const a = +state.defending, b = 1 - a;
      const opponent = new Uint8Array(w.memory.buffer, w.side(b), w.side_bytes());
      function project(s, i) {
        encoder(s, i === 1, side[i])(s);
        w.encode(i);
      }
      const saved = [state.other, ...opponents].map(s => {
        project(s, b);
        return opponent.slice();
      });
      return (mine, across, baselines) => {
        project(mine, a);
        if (!across) {
          opponent.set(saved[0]);
          return probability(a);
        }
        let total = 0;
        for (let i = 1; i < saved.length; i++) {
          opponent.set(saved[i]);
          const p = probability(a);
          if (baselines) baselines.push(p);
          total += p;
        }
        return total / opponents.length;
      };
    }
    function sequence(state) {
      validate(state);
      const slots = ["mine", "other", "second"];
      const rows = [];
      const encoders = slots.map((key, i) => {
        const update = encoder(state[key], i === 1, side[i]);
        rows[i] = update(state[key]);
        w.encode(i);
        return update;
      });
      const target = state.defending ? "other" : state.target;
      const changed = target === "both" ? [0, 2] : [slots.indexOf(target)];
      const {members, arrivals, other} = state;
      return ratio => {
        if (ratio) for (const i of changed) {
          rows[i] = encoders[i]({...state[slots[i]], ratio});
          w.encode(i);
        }
        const opening = w.sequence();
        const single = state.defending ? 1 - opening : undefined;
        // Split each quality across members, reserving small supplemental
        // stacks for the lead. Only the other members can reinforce.
        const stacks = rows[1].flatMap(row => row.counts.filter(n =>
          n && (row.q.key === other.quality || n > 250)));
        let troops = 0;
        const levels = [];
        for (let i = 0; i <= 5; i++) {
          if (i) for (const n of stacks) troops += Math.floor((n + members - i - 1) / members);
          const p = w.capture_probability(troops / other.total);
          if (!Number.isFinite(p)) throw Error("Invalid double rally score.");
          levels.push(state.defending ? 1 - p : p);
        }
        const p = arrivals < 0 ? sum([.05, .25, .40, .25, .05].map((v, i) => v * levels[i])) : levels[arrivals];
        return state.defending ? {p, levels, single, both:p} : {p, levels};
      };
    }
    return {prepare, compare, sequence, side};
  }

  function strongerRatios(ranked, current) {
    ranked.sort((a, b) => b.p - a.p);
    const picks = [];
    for (const m of ranked) {
      if (m.p <= current.p) break;
      if (picks.every(n => m.ratio.some((v, i) => Math.abs(v - n.ratio[i]) >= 3))) picks.push(m);
      if (picks.length === 3) break;
    }
    return picks;
  }

  // Only the two conditional hold rates are needed when the slider moves.
  // Leave the cached rows in grid order so ties never depend on slider history.
  function garrison(result, doubleShare) {
    if (!number(doubleShare, 0, 100)) throw Error("Choose a double rally frequency from 0 to 100%.");
    const d = doubleShare / 100;
    const mix = row => ({...row, p: (1 - d) * row.single + d * row.both});
    const current = mix(result.current);
    const picks = result.candidates && strongerRatios(result.candidates.map(mix), current);
    return {...result, current, picks, doubleShare};
  }

  function double(net, state, search) {
    const score = net.sequence(state);
    const current = score();
    if (!search) return state.defending ? garrison({current}, state.doubleShare) : {current};
    const start = performance.now(), ranked = [];
    // Sample the three ratio families seen by the trained head. Keep all
    // other settings fixed, including each rally's independent lead heroes.
    for (let inf = 300; inf <= 770; inf += 10) {
      const rest = 1000 - inf;
      const shares = new Set([.35, .4, .45, .5, .55, .6, .65].map(k => Math.round(rest * k)));
      for (const n of [0, 1, 5, 10, 20, 30, 40, 50, 70, 100]) {
        shares.add(n);
        shares.add(rest - n);
      }
      for (const n of shares) {
        const ratio = [inf / 10, n / 10, (rest - n) / 10];
        const {p, single} = score(ratio);
        ranked.push(state.defending ? {ratio, single, both:p} : {ratio, p});
      }
    }
    const result = state.defending
      ? garrison({current, candidates:ranked}, state.doubleShare)
      : {current, picks:strongerRatios(ranked, current)};
    return {...result, count: ranked.length, ms: performance.now() - start};
  }

  // All bands (-1) and individual bands (0..3) use the same fixed set,
  // with 20 examples per build per band. Peers (-2) use the equipment
  // and overall stat levels of the unmodified march for every comparison.
  function opponentPanel(state, band = -1) {
    const {gen, phase, defending, mine} = state;
    const cap = limits(state), pool = eligible(gen);
    const tiers = options(cap);
    const leads = units.map((_, u) => pool.filter(i => heroes[i].lead && heroes[i].unit === u));
    const recent = leads.map(group => group.filter(i => heroes[i].gen >= gen - 2));
    const latest = leads.map(group => group.filter(i => heroes[i].gen === gen));
    const older = ["Mia","Philly","Molly"].map(named).filter(i => pool.includes(i));
    const support = (defending
      ? ["Jessie","Jasser","Seo-yoon","Mia","Norah","Hendrik","Renee"]
      : ["Patrick","Sergey","Philly","Norah","Gatot","Hendrik"])
      .map(named).filter(i => pool.includes(i));
    let seed = 12091 + 71 * gen + 3 * phase + Number(defending);
    const draw = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const pick = group => group[Math.floor(draw() * group.length)];
    const result = [];
    generations[gen - 1].stats.forEach((builds, strength) => {
      builds.forEach((base, shape) => {
        for (let k = 0; k < 20; k++) {
          const anchor = Math.floor(draw() * 3);
          const team = recent.map((group, u) => {
            if (anchor === u || k % 3 === 0 || draw() < 0.46) return pick(latest[u]);
            return pick(u === 1 && draw() < 0.45 ? older : group);
          });
          const joiners = state.solo ? [] : Array.from({length:4}, () => pick(draw() < 0.85 ? support : pool));
          if (!state.solo && draw() < 0.4) joiners[1] = joiners[0];
          const infantry = Math.round(32 + 40 * draw());
          const lancer = pick([0, 0.1, 1, 2, 5, 10, 15, 20, 25]);
          const ratio = [infantry, lancer, Math.round((100-infantry-lancer)*10)/10];
          const t12 = cap.tier >= 12 && draw() < [0.08,0.28,0.62,0.85][strength];
          const t11 = cap.tier >= 11 && draw() < [0.34,0.65,0.85,0.96][strength];
          const tier = t12 ? 12 : t11 ? 11 : 10;
          const min = cap.fc - Math.max(0, (tier === 10 ? 4 : 3) - strength);
          const q = pick(tiers.filter(q => q.tier === tier && q.fc >= min));
          const mixes = q.mixes.filter(Boolean);
          const mix = mixes.length && draw() < 0.45 ? pick(mixes) : 0;
          const widget = Math.min(10, [1,3,6,9][strength] + Math.floor(draw() * 6));
          const scale = 0.9 + 0.2 * draw();
          const stats = base.map(v => cents(v * scale * (0.94 + 0.12 * draw())) / 100);
          const total = Math.round((85000 + 11250 * gen) * (state.solo ? 0.9 + 0.2 * draw() : 6.6 + 2.7 * draw()) * (0.94 + 0.035 * strength));
          const skill = !t12 ? 0 : state.solo ? 3 : pick([12,15,18,21,24,24]);
          // Filter after drawing so band comparisons use the exact same rivals.
          if (band >= 0 && strength !== band) continue;
          if (band === -2) {
            const column = (values, j) => values[j] + values[j+4] + values[j+8];
            const peer = stats.map((v, i) => Math.min(10000,
              cents(v * column(mine.stats, i%4) / column(base, i%4)) / 100));
            const widgets = widgetLevels(0);
            team.forEach((id, u) => { widgets[id] = mine.widgets[mine.leads[u]]; });
            result.push({...mine, leads:team, joiners, ratio, stats:peer, shape, strength:-1, widgets});
          } else {
            result.push({leads:team, joiners, strength, shape, ratio, total, quality:q.key, skill,
              widgets:widgetLevels(widget), mix, stats});
          }
        }
      });
    });
    return result;
  }

  function increased(mine, index, amount) {
    const stats = mine.stats.slice();
    stats[index] = (ticks(stats[index]) + ticks(amount)) / 10000;
    return {...mine, stats};
  }

  // Search from the low end because the neural response need not be
  // monotonic. Refine the first observed crossing to a tenth of a stat
  // point. Keep the actual score at the upper end of the bracket.
  function threshold(score, base, limit) {
    const goal = base + 0.01;
    if (goal >= 1) return {reason:"ceiling"};
    let lo = 0;
    const end = Math.floor(cents(limit) / 10);
    while (lo < end) {
      let hi = Math.min(end, lo + (lo < 100 ? 10 : lo < 500 ? 50 : lo < 2000 ? 100 : 250));
      let p = score(hi / 10);
      if (p >= goal) {
        while (hi - lo > 1) {
          const mid = Math.floor((lo + hi) / 2);
          const candidate = score(mid / 10);
          if (candidate >= goal) { hi = mid; p = candidate; }
          else lo = mid;
        }
        return {amount:hi / 10, p, gain:p - base};
      }
      lo = hi;
    }
    return {reason:"unreached", limit:end / 10};
  }

  function advise(net, state, {mode, amount, band, limit}) {
    validate(state);
    if (!["fixed","target"].includes(mode) || ![10,25,50].includes(amount) ||
        !number(band,-2,3) || ![100,500,1000].includes(limit)) throw Error("Invalid stat comparison.");
    const start = performance.now(), mine = state.mine;
    const rivals = opponentPanel(state, band);
    const evaluate = net.compare(state, rivals);
    const troops = allocation(mine).amounts;
    const plan = statPlan(mine, state.defending);
    const baselines = [];
    const current = {p:evaluate(mine, false)}, average = evaluate(mine, true, baselines);
    const distribution = [0,0,0,0,0];
    for (const p of baselines) {
      distribution[p <= 0.1 ? 0 : p < 0.4 ? 1 : p <= 0.6 ? 2 : p < 0.9 ? 3 : 4]++;
    }
    const rows = mine.stats.map((value, index) => {
      function compare(across, base) {
        if (!troops[Math.floor(index / 4)]) return {reason:"absent"};
        const room = Math.floor((100000000 - ticks(value)) / 100) / 100;
        const score = delta => evaluate(increased(mine, index, delta), across);
        if (mode === "target") return threshold(score, base, Math.min(room, limit));
        if (amount > room) return {reason:"limit"};
        const p = score(amount);
        return {amount, p, gain:p - base};
      }
      const exact = compare(false, current.p), panel = compare(true, average);
      for (const choice of [exact, panel]) if (!choice.reason)
        choice.after = plan.value(index, "battle", value + choice.amount);
      return {index, before:plan.value(index), exact, panel};
    });
    return {current, average, rows, distribution, count:rivals.length, ms:performance.now()-start};
  }

  // Refine each pass independently, then rank the union of both searches.
  function search(net, state) {
    const start = performance.now(), score = net.prepare(state);
    const {mine, vary} = state;
    const current = {leads: mine.leads, joiners: mine.joiners, ratio: mine.ratio, ...score(mine)};
    const candidates = new Map();
    function evaluate(key, march) {
      if (!candidates.has(key)) candidates.set(key, {...march, ...score(march)});
      return candidates.get(key);
    }
    searchPass(state, 2400, evaluate);
    if (vary.joiners || (vary.leads && vary.ratio)) searchPass(state, 4800, evaluate);
    const picks = recommendations([...candidates.values()], current);
    return {current, picks, count: candidates.size + 1, ms: performance.now() - start};
  }

  function searchPass(state, width, evaluate) {
    const {mine, vary, gen, excluded} = state;
    const eligibleIds = eligible(gen);
    const leads = units.map((_, u) => eligibleIds.filter(id =>
      heroes[id].lead && heroes[id].unit === u && !excluded.leads.includes(id)));
    const {representative, pool:supports} = joinerOptions(gen, excluded.joiners);
    if (vary.leads && leads.some(pool => !pool.length)) throw Error("Allow at least one lead of each class.");
    if (vary.joiners && !supports.length) throw Error("Allow at least one joiner.");
    const seen = new Set(), ranked = [];
    const key = m => [m.leads, m.joiners, m.ratio].join("|");
    seen.add(key(vary.joiners ? {...mine,joiners:mine.joiners.map(id => representative[id])} : mine));
    const anchors = leads.flatMap((pool, u) =>
      pool.filter(id => heroes[id].gen === gen).map(id => [u,id]));
    const anchorNeeded = vary.leads && anchors.length > 0;
    const hasAnchor = ids => ids.some(id => heroes[id].gen === gen);
    function consider(l, j, r) {
      if (anchorNeeded && !hasAnchor(l)) return;
      if (vary.leads && !l.every((id, i) => leads[i].includes(id))) return;
      if (vary.joiners && !j.every(id => supports.includes(id))) return;
      const m = {leads: l, joiners: j, ratio: r}, fingerprint = key(m);
      if (seen.has(fingerprint)) return;
      seen.add(fingerprint);
      ranked.push(evaluate(fingerprint, m));
    }
    // Keep the strongest ratio for each lineup. A permutation of the same
    // four joiners does not earn an additional recommendation slot.
    function differentLineups(limit) {
      const lineups = new Set(), options = [];
      for (const m of ranked.sort(byScore)) {
        const lineup = lineupKey(m);
        if (lineups.has(lineup)) continue;
        lineups.add(lineup);
        options.push(m);
        if (options.length === limit) break;
      }
      return options;
    }
    // A repeatable sampler for candidate selection only. No battle is run here.
    let index = 29;
    function pick(pool) {
      index = (Math.imul(index, 1664525) + 1013904223) >>> 0;
      return pool[Math.floor((index / 4294967296) * pool.length)];
    }
    const ratio = (i, l) => [i / 10, l / 10, (1000 - i - l) / 10];
    const main = mine.leads.map((id, u) => vary.leads && !leads[u].includes(id) ? leads[u].at(-1) : id);
    if (anchorNeeded && !hasAnchor(main)) main[anchors[0][0]] = anchors[0][1];
    const join = mine.joiners.map(id => vary.joiners ? representative[id] || supports[0] : id);
    consider(main, join, mine.ratio);
    if (vary.ratio && !vary.leads && !vary.joiners) {
      // Exhaust the whole-percent simplex for fixed heroes. Include narrow decoys.
      for (let i = 0; i <= 1000; i += 10) {
        for (let l = 0; l <= 1000 - i; l += 10) consider(main, join, ratio(i, l));
        if (i < 1000) for (const l of [1, 5]) consider(main, join, ratio(i, l));
      }
    } else if (vary.leads || vary.joiners) {
      const modern = leads.map(pool => pool.filter(id => heroes[id].gen >= gen - 2 ||
        ["Mia", "Philly", "Molly"].includes(heroes[id].name)));
      const preferred = supports.filter(id => ["Norah","Hendrik","Jessie","Patrick","Jasser",
        "Gatot","Mia","Sergey","Seo-yoon","Philly"].includes(heroes[id].name));
      const ratios = [mine.ratio];
      if (vary.ratio) {
        for (let i = 250; i <= 800; i += 50)
          for (const l of [0, 1, 5, 10, 20, 40, 50, 100, 150, 200, 300, 400])
            if (i + l <= 1000) ratios.push(ratio(i, l));
        for (const r of ratios) consider(main, join, r);
      }
      const replace = (list, i, v) => list.map((id, k) => k === i ? v : id);
      function neighbors(m) {
        if (vary.leads) for (let i = 0; i < 3; i++)
          for (const id of leads[i]) consider(replace(m.leads, i, id), m.joiners, m.ratio);
        if (vary.joiners) for (let i = 0; i < 4; i++)
          for (const id of supports) consider(m.leads, replace(m.joiners, i, id), m.ratio);
      }
      neighbors({leads: main, joiners: join, ratio: mine.ratio});
      if (vary.leads && !vary.joiners && !vary.ratio) {
        for (const a of leads[0]) for (const b of leads[1]) for (const c of leads[2])
          consider([a,b,c], join, mine.ratio);
      } else {
        for (let k = 0; k < width; k++) {
          const l = vary.leads ? leads.map((pool, u) =>
            pick(k % 5 && modern[u].length ? modern[u] : pool)) : main;
          if (anchorNeeded && !hasAnchor(l)) {
            const [u,id] = pick(anchors);
            l[u] = id;
          }
          const j = vary.joiners ? join.map((id, u) =>
            k % 7 === 0 && u < 2 ? id : pick((k + u) % 4 && preferred.length ? preferred : supports)) : join;
          consider(l, j, pick(ratios));
        }
      }
      for (const m of differentLineups(6)) {
        neighbors(m);
        if (!vary.ratio) continue;
        for (const r of ratios) consider(m.leads, m.joiners, r);
      }
      if (vary.ratio) {
        for (const m of differentLineups(6)) {
          for (let di = -40; di <= 40; di += 10) for (const dl of [-20,-10,-5,0,5,10,20]) {
            const i = toPoints(m.ratio[0]) + di, l = toPoints(m.ratio[1]) + dl;
            if (i >= 0 && l >= 0 && i + l <= 1000) consider(m.leads, m.joiners, ratio(i, l));
          }
        }
      }
    }
  }
  return {example, defaultJoiners, validate, eligible, joinerOptions, limits, options, quality, counts, fromRows, allocation, statPlan, battleStats, defendingSide,
    payload, network, search, opponentPanel, increased, advise, doubleExample, double, garrison};
}
