import {counts, ratioOf, classTotals} from "./troops.js";

const $ = id => document.getElementById(id);
const entryModes = new WeakMap();
const sum = a => a.reduce((x, y) => x + y, 0);
const validCount = n => Number.isInteger(n) && n >= 0 && n <= 10000000;
const validRatio = r => r.every(n => n >= 0 && n <= 100 && Number.isInteger(n * 10)) &&
  sum(r.map(n => Math.round(n * 10))) === 1000;

export function readCount(text) {
  const v = text.trim();
  return /^(\d+|\d{1,3}([,.\s]\d{3})+)$/.test(v) ? Number(v.replace(/[.,\s]/g, "")) : NaN;
}

// Use the same balancing rule in the main march and in each quality row.
export function editSplit(fields, input) {
  const values = Array.from(fields, field => field.valueAsNumber);
  const index = Number(input.dataset.ratio), balance = index === 2 ? 0 : 2;
  const keep = 3 - index - balance;
  if ([index, keep].every(i => values[i] >= 0 && values[i] <= 100)) {
    if (values[keep] + values[index] > 100) {
      values[keep] = Math.round((100 - values[index]) * 10) / 10;
      fields[keep].value = values[keep];
    }
    values[balance] = Math.round((100 - values[index] - values[keep]) * 10) / 10;
    fields[balance].value = values[balance];
  }
  return values;
}

export function editTroops({core, state, who, label, unit, dot, tierLabel, fmt, pick,
                           show, saveButtons, apply}) {
  const s = state[who], available = core.options(core.limits(state));
  const baseline = validRatio(s.ratio) ? s.ratio : [50, 20, 30];
  const makeRow = (key, amounts) => ({
    key, counts: amounts, total: sum(amounts), ratio: sum(amounts) ? ratioOf(amounts) : baseline.slice()
  });
  const rows = validCount(s.total) && s.total
    ? core.allocation(s, baseline).rows.filter(r => sum(r.counts)).map(r => makeRow(r.q.key, r.counts.slice()))
    : [makeRow(s.quality, [0, 0, 0])];
  let exact = entryModes.get(s) ?? !!(s.composition || s.mix);
  const unused = () => available.filter(q => !rows.some(r => r.key === q.key));
  show(label + " troop mix", `
    <div id="quality-editor">
      <div class="quality-modes switch" role="group" aria-label="Troop entry">
        <button type="button" data-mode="ratio">Count + ratio</button>
        <button type="button" data-mode="counts">Exact counts</button>
      </div>
      <div id="quality-rows"></div>
      <div class="button-row quality-tools"><button type="button" class="secondary" data-add>+ Add quality</button></div>
      <div class="quality-summary" id="quality-summary" aria-live="polite"></div>
      <p class="notice" role="alert" id="quality-error" hidden></p>
    </div>`, saveButtons, "wide");
  const editor = $("quality-editor"), grid = $("quality-rows"), error = $("quality-error");

  function draw() {
    for (const b of editor.querySelectorAll("[data-mode]"))
      b.setAttribute("aria-pressed", String(exact === (b.dataset.mode === "counts")));
    grid.innerHTML = rows.map((r, i) => {
      const choices = available.filter(q => q.key === r.key || !rows.some(row => row.key === q.key));
      const name = "Quality " + (i + 1);
      return `<div class="quality-row" data-row="${i}">
        <div class="field"><span>Quality</span>${pick(name, "data-tier", choices.map(q => [q.key, tierLabel(q)]), r.key)}</div>
        <div class="field"><span>Troops</span>${exact
          ? `<output>${validCount(r.total) ? fmt(r.total) : "—"}</output>`
          : `<input data-size inputmode="numeric" aria-label="${name} troop count" value="${fmt(r.total)}">`}</div>
        ${unit.map((u,j) => `<label class="field"><span>${dot(j)}${u}${exact ? "" : " %"}</span>${exact
          ? `<input data-amount="${j}" inputmode="numeric" aria-label="${name} ${u} count" value="${fmt(r.counts[j])}">`
          : `<input data-ratio="${j}" type="number" step="0.1" min="0" max="100" aria-label="${name} ${u} percent" value="${r.ratio[j]}">`}</label>`).join("")}
        <button type="button" class="quiet" data-remove aria-label="Remove quality ${i+1}" ${rows.length === 1 ? "disabled" : ""}>×</button>
      </div>`;
    }).join("");
    editor.querySelector(".quality-tools").hidden = !unused().length;
    update();
  }

  function update() {
    const valid = rows.every(r => r.counts.every(validCount) && validCount(r.total) && validRatio(r.ratio));
    const amounts = classTotals(rows), total = sum(amounts);
    const message = !valid ? (exact ? "Enter whole troop counts." : "Use whole troop counts and ratios in 0.1% steps.")
      : rows.some(r => !r.total) ? "Enter troops for each quality or remove the empty row."
      : total < 1000 || total > 10000000 ? "Enter 1,000 to 10,000,000 troops in total."
      : state.second && !amounts[0] ? "Double rally requires some infantry." : "";
    $("save").disabled = !!message;
    error.hidden = !message;
    error.textContent = message;
    for (const b of editor.querySelectorAll("[data-mode], [data-add]")) b.disabled = !valid;
    const summary = $("quality-summary");
    summary.hidden = !valid || !total;
    if (!summary.hidden) {
      const ratio = ratioOf(amounts);
      summary.innerHTML = `<div><span>Total</span><strong>${fmt(total)}</strong></div>` +
        amounts.map((n,u) => `<div><span>${dot(u)}${unit[u]}</span><strong>${fmt(n)}</strong><small>${ratio[u]}%</small></div>`).join("");
    }
  }

  editor.oninput = e => {
    const input = e.target, el = input.closest("[data-row]");
    if (!el || !input.matches("input")) return;
    const r = rows[el.dataset.row];
    if (exact) {
      r.counts[input.dataset.amount] = input.value.trim() ? readCount(input.value) : 0;
      r.total = sum(r.counts);
      if (r.total && r.counts.every(validCount)) r.ratio = ratioOf(r.counts);
      el.querySelector("output").value = validCount(r.total) ? fmt(r.total) : "—";
    } else {
      if (input.hasAttribute("data-size")) r.total = readCount(input.value);
      else r.ratio = editSplit(el.querySelectorAll("[data-ratio]"), input);
      if (validCount(r.total) && validRatio(r.ratio)) r.counts = counts(r.ratio, r.total);
    }
    update();
  };
  editor.onchange = e => {
    const input = e.target;
    if (input.hasAttribute("data-tier")) {
      const i = input.closest("[data-row]").dataset.row;
      rows[i].key = input.value;
      draw();
      grid.querySelectorAll("[data-tier]")[i].focus();
    } else if (input.matches("[data-size],[data-amount]")) {
      const n = readCount(input.value);
      if (validCount(n)) input.value = fmt(n);
    }
  };
  editor.onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.mode) exact = b.dataset.mode === "counts";
    else if (b.hasAttribute("data-add")) {
      const choices = unused(), tier = core.quality(s).tier;
      const next = choices.findLast(q => q.tier < tier) ?? choices.at(-1);
      rows.push(makeRow(next.key, [0, 0, 0]));
    } else if (b.hasAttribute("data-remove")) rows.splice(Number(b.closest("[data-row]").dataset.row), 1);
    draw();
    if (b.hasAttribute("data-add")) {
      const input = grid.lastElementChild.querySelector("input");
      input.focus();
      input.select();
    }
  };
  $("save").onclick = () => {
    const patch = core.fromRows(rows.map(({key, counts}) => ({key, counts})), available);
    entryModes.set(s, exact);
    apply(patch);
  };
  draw();
}
