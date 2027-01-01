// The editor, model and exports all allocate whole troops the same way.
const sum = values => values.reduce((a, b) => a + b, 0);
const classes = [0, 1, 2];

function distribute(weights, total) {
  const scale = sum(weights);
  if (total === scale) return weights.slice();
  const products = weights.map(v => v * total);
  const result = products.map(v => Math.floor(v / scale));
  const left = total - sum(result);
  if (left) {
    const order = weights.map((_, i) => i).sort((a, b) => products[b] % scale - products[a] % scale);
    for (let i = 0; i < left; i++) result[order[i]]++;
  }
  return result;
}

export const counts = (ratio, total) => distribute(ratio.map(v => Math.round(v * 10)), total);
export const ratioOf = amounts => distribute(amounts, 1000).map(v => v / 10);
export const classTotals = rows => classes.map(u => sum(rows.map(r => r.counts[u])));

// Keep a one-troop supplement at one. When reducing a class, retain each
// nonempty stack if there are enough troops left to do so.
function resize(weights, total) {
  if (total === sum(weights)) return weights.slice();
  if (!total) return weights.map(() => 0);
  const active = weights.filter(Boolean).length;
  const singles = weights.filter(v => v === 1).length;
  if (total < active || singles === active) return distribute(weights, total);
  const regular = weights.map(v => v === 1 ? 0 : v);
  const result = distribute(regular, total - singles);
  for (const [i, weight] of weights.entries()) {
    if (weight === 1) result[i] = 1;
    else if (weight && !result[i]) {
      result[result.indexOf(Math.max(...result))]--;
      result[i] = 1;
    }
  }
  return result;
}

export function createTroops(qualities) {
  const byKey = new Map(qualities.map(q => [q.key, q]));
  const quality = s => byKey.get(s.quality);

  function fromRows(rows, available) {
    if (!Array.isArray(rows) || !rows.length || rows.length > available.length)
      throw Error("Choose at least one available quality.");
    const used = new Set();
    let highest;
    for (const {key, counts: amounts} of rows) {
      const q = byKey.get(key);
      if (!available.includes(q)) throw Error("Choose a quality available in this generation.");
      if (used.has(key)) throw Error("Use one row per quality.");
      used.add(key);
      if (!highest || highest.bin < q.bin) highest = q;
      if (!Array.isArray(amounts) || amounts.length !== 3 ||
          !amounts.every(v => Number.isInteger(v) && v >= 0 && v <= 10000000) || !sum(amounts))
        throw Error("Enter whole troop counts and at least one troop per quality.");
    }
    const amounts = classTotals(rows), total = sum(amounts);
    if (total < 1000 || total > 10000000) throw Error("Enter 1,000 to 10,000,000 troops in total.");
    const ratio = ratioOf(amounts);
    // Keep an exact reference even for a single row when the visible
    // percentages would lose troops to rounding.
    const rounded = counts(ratio, total).some((n, i) => n !== amounts[i]);
    // Keep the existing FC7 preset, including when a previously empty
    // troop class appears in a suggested ratio.
    let mix = 0;
    if (!rounded && rows.length === 2) {
      const extra = rows.find(row => row.key !== highest.key), q = byKey.get(extra.key);
      if (q.fc === 7 && highest.mixes.includes(q.tier) &&
          extra.counts.every((n, u) => n === +(amounts[u] > 1))) mix = q.tier;
    }
    return {quality: highest.key, mix, total, ratio,
      composition: rounded || (rows.length > 1 && !mix) ? rows : null};
  }

  function plan(s) {
    const primary = quality(s);
    if (!s.composition) {
      const extra = s.mix && byKey.get("t" + s.mix + "_fc7");
      return (ratio = s.ratio) => {
        const amounts = counts(ratio, s.total);
        const rows = [{q: primary, counts: amounts}];
        if (extra) {
          const low = amounts.map(n => +(n > 1));
          rows[0].counts = amounts.map((n, i) => n - low[i]);
          rows.push({q: extra, counts: low});
        }
        return {amounts, rows};
      };
    }
    const ref = s.composition, original = classTotals(ref), rounded = ratioOf(original);
    const overall = ref.map(row => sum(row.counts));
    const weights = original.map((n, u) => n ? ref.map(row => row.counts[u]) : overall);
    return (ratio = s.ratio) => {
      // The percentage fields are a rounded view of exact counts. A ratio
      // search keeps the quality proportions inside each troop class.
      const amounts = ratio.every((v, i) => v === rounded[i])
        ? resize(original, s.total) : counts(ratio, s.total);
      const split = weights.map((w, u) => resize(w, amounts[u]));
      const rows = ref.map(({key}, i) => ({q: byKey.get(key), counts: split.map(col => col[i])}));
      return {amounts, rows};
    };
  }

  return {quality, fromRows, plan};
}
