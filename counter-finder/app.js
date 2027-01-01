import {createCounter, counterWindowPoints} from "./counter.js";
import {editTroops, editSplit, readCount} from "./troop-editor.js";
import {createDoubleUI} from "./double.js";
import {createAdvisor} from "./advisor.js";
import {simulatorHome, setupLink, bookmarkLink} from "./handoff.js";

const $ = id => document.getElementById(id);

// Keep the site's theme switch in this tool's header.
const theme = $("darkModeToggle");
if (theme) {
  theme.removeAttribute("style");
  theme.classList.add("text-btn");
  $("header-tools").append(theme);
}

function start(worker, catalog, weightsIntegrity) {
  const core = createCounter(catalog);
  const {heroes, generations, label: model} = catalog;
  $("status").onclick = () => {
    const report = $("model-results");
    const content = report.dataset.weights === weightsIntegrity ? report.innerHTML :
      "<p>Performance results are unavailable for this checkpoint.</p>";
    show(model + " · #" + catalog.checkpoint, content);
  };
  const unit = ["Infantry", "Lancer", "Marksman"];
  const bands = ["Lower", "Middle", "Upper", "High"];
  const builds = ["Balanced", "Marksman", "Lancer"];
  const attributes = ["Attack", "Defense", "Lethality", "Health"];
  const name = i => heroes[i].name.replace("WuMing", "Wu Ming");
  const names = ids => ids.map(name).join(" · ");
  const dot = i => `<i class="dot unit-${i}"></i>`;
  const options = (entries, selected) => entries.map(([value, label]) =>
    `<option value="${value}"${selected === value ? " selected" : ""}>${label}</option>`).join("");
  const pick = (label, attr, list, selected) =>
    `<label class="picker"><select aria-label="${label}" ${attr}>${options(list, selected)}</select></label>`;
  const fmt = n => n.toLocaleString("en-US");
  const percent = p => p > 0.9995 ? ">99.9%" : p < 0.0005 ? "<0.1%" : (p * 100).toFixed(1) + "%";
  const tierLabel = q => "T" + q.tier + (q.fc ? " FC" + q.fc : "");
  const isMixed = s => !!s.mix || s.composition?.length > 1;
  const qualityLabel = s => isMixed(s) ? "Mixed (" + (s.composition?.length ?? 2) + ")" : tierLabel(core.quality(s));
  const troopLines = (s, ratio = s.ratio) => core.allocation(s, ratio).rows
    .filter(row => row.counts.some(Boolean))
    .map(row => tierLabel(row.q) + " – " + row.counts.map(fmt).join(" / "));
  const readNumber = input => !input.value.trim() ? NaN : Number(input.value);
  const modal = $("modal"), drafts = new Map();
  let state = core.example(), active = null, version = 0, toastTimer;
  let undo = null, jumpToResults = false;

  function toast(message) {
    clearTimeout(toastTimer);
    (modal.open ? modal : document.body).append($("toast"));
    $("toast").textContent = message;
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 2800);
  }

  function show(title, html, footer = "", kind = "") {
    $("dialog-title").textContent = title;
    $("body").innerHTML = html;
    $("actions").innerHTML = footer;
    $("actions").hidden = !footer;
    modal.className = kind;
    modal.showModal();
    $("body").scrollTop = 0;
  }
  $("close").onclick = () => modal.close();
  modal.addEventListener("click", e => {
    if (e.target.closest("[data-cancel]")) modal.close();
    if (e.target !== modal) return;
    const rect = modal.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
      modal.close();
  });
  const saveButtons = `<button type="button" class="secondary" data-cancel>Cancel</button>
    <button type="button" id="save" class="primary">Apply changes</button>`;

  async function copy(value, message) {
    try {
      await navigator.clipboard.writeText(value);
      toast(message);
    } catch {
      const field = document.createElement("textarea");
      field.readOnly = true;
      field.value = value;
      (modal.open ? $("body") : document.body).append(field);
      field.select();
      let done = false;
      try { done = document.execCommand("copy"); } catch {}
      field.remove();
      if (done) toast(message);
      else window.prompt("Select and copy this text", value);
    }
  }

  const marchLabel = who => state.second
    ? {mine:"First rally", second:"Second rally", other:"Garrison"}[who]
    : who === "mine" ? "Your" : "Opponent";
  const planFor = who => core.statPlan(state[who], core.defendingSide(state, who));
  const roleName = defending => state.solo ? "Solo" : defending ? "Garrison" : "Rally";
  function widgetSummary(factors) {
    const active = factors.flatMap((f, j) => f === 10000 ? [] :
      ["+" + (f - 10000) / 100 + "% " + attributes[j].toLowerCase()]);
    return active.join(" · ") || "No active widget skills";
  }

  function heroPicker(who, group, id, index) {
    const lead = group === "leads";
    const label = marchLabel(who) + " " +
      (lead ? unit[index] + " lead" : "joiner " + (index + 1));
    const pool = core.eligible(state.gen).filter(i => !lead || (heroes[i].lead && heroes[i].unit === index))
      .sort((a,b) => heroes[b].gen - heroes[a].gen || name(a).localeCompare(name(b)));
    return `<label class="hero ${lead ? "lead" : "joiner"}">
      <span>${lead ? `<small>${dot(index)}${unit[index]}</small>` : ""}
        <b>${name(id)}</b></span>
      <select aria-label="${label}" data-group="${group}" data-slot="${index}">
        ${options(pool.map(i => [i, name(i) + " · Gen " + heroes[i].gen]), id)}
      </select></label>`;
  }

  function mixBar(ratios) {
    return `<div class="mix" aria-hidden="true">${ratios.map((n, i) =>
      `<i class="unit-${i}" style="width:${n}%"></i>`).join("")}</div>`;
  }

  // Keep view settings and the last manual profile with each generation's
  // march. Only the current base percentages go to the scoring worker.
  const editors = new WeakMap();
  const chosenJoiners = new WeakSet();
  function editor(s) {
    if (!editors.has(s)) editors.set(s, {basis: "battle", custom: null, pending: null});
    return editors.get(s);
  }

  function statSection(who, label) {
    const s = state[who];
    return `<section class="stats" aria-label="${label} stats">
      <div class="stat-settings">
        <div class="field"><label for="${who}-band">Stat band</label>
          ${pick(label + " stat band", `id="${who}-band" data-band`, [...bands.entries(), [-1,"Custom"]], s.strength)}
        </div>
        <div class="field"><label for="${who}-build">Build</label>
          ${pick(label + " build", `id="${who}-build" data-build`, [...builds.entries(), [-1,"Custom"]], s.shape)}
        </div>
        <div class="field"><span>Stats (%)</span>
          <div class="switch" role="group" aria-label="${label} stat entry">
            <button type="button" data-basis="base">Base</button>
            <button type="button" data-basis="permanent">Permanent</button>
            <button type="button" data-basis="battle">Battle</button>
          </div>
        </div>
      </div>
      <button type="button" data-skills class="widget-summary" aria-label="${label} widget levels">
        <span id="${who}-widgets"></span></button>
      <div class="stat-grid">
        <span></span>${attributes.map(h => `<span>${h}</span>`).join("")}
        ${unit.map((u,i) => `<span>${dot(i)}${u.slice(0,3)}<span>${u.slice(3)}</span></span>` +
          attributes.map((h,j) => `<input type="number" inputmode="decimal" required step="0.01"
            data-stat="${4*i+j}" aria-label="${label} ${u} ${h}" aria-describedby="${who}-note">`).join("")).join("")}
      </div>
      <div class="stat-note" hidden><span id="${who}-note" aria-live="polite"></span>
        <button type="button" class="text-btn" data-restore-stats>Undo edit</button>
      </div>
    </section>`;
  }

  function syncStatControls(who) {
    const s = state[who], view = editor(s), panel = $(who);
    panel.querySelector("[data-band]").value = s.strength;
    const build = panel.querySelector("[data-build]");
    build.disabled = s.strength < 0;
    build.querySelector('[value="-1"]').hidden = true;
    build.value = build.disabled ? -1 : s.shape;
    for (const button of panel.querySelectorAll("[data-basis]")) {
      button.setAttribute("aria-pressed", String(button.dataset.basis === view.basis));
      button.disabled = !!view.pending;
    }
    const note = $(who + "-note");
    note.parentElement.hidden = !view.pending;
    const invalid = panel.querySelector('[data-stat][aria-invalid="true"]');
    const hint = invalid ? invalid.title + ". Use up to two decimals. Check the leads and widget levels." : "";
    if (note.textContent !== hint) note.textContent = hint;
  }

  function readStats(who) {
    const s = state[who], view = editor(s);
    const fields = [...$(who).querySelectorAll("[data-stat]")];
    const plan = planFor(who);
    const values = fields.map((input, i) => {
      input.setAttribute("aria-invalid", String(!input.validity.valid));
      if (!input.validity.valid) return NaN;
      const value = input.valueAsNumber;
      // Editing another field must preserve the exact inverse of a report stat.
      return value === plan.value(i, view.basis) ? s.stats[i] : plan.toBase(i, view.basis, value);
    });
    if (values.every(Number.isFinite)) {
      view.pending = null;
      view.custom = values;
    } else {
      view.pending ??= {previous: {stats: s.stats, strength: s.strength}};
      view.pending.invalid = fields.map(input => input.validity.valid ? null : input.value);
    }
    s.strength = -1;
    s.stats = values;
    syncStatControls(who);
  }

  function drawStats(who) {
    const s = state[who], view = editor(s);
    const plan = planFor(who);
    const summary = $(who + "-widgets");
    const levels = s.leads.map(id => s.widgets[id]).join(" / ");
    summary.textContent = roleName(core.defendingSide(state, who)) + " widgets " + levels + " · " +
      widgetSummary(plan.factors);
    summary.parentElement.title = s.leads.map(id => name(id) + " " + s.widgets[id]).join(" · ") +
      " · Edit widget levels";
    $(who).querySelectorAll("[data-stat]").forEach((input, i) => {
      input.min = plan.value(i, view.basis, 0);
      input.max = plan.value(i, view.basis, 10000);
      input.value = view.pending?.invalid[i] ?? plan.value(i, view.basis);
      input.title = `${input.getAttribute("aria-label")} · ${input.min}–${input.max}%`;
      input.removeAttribute("aria-invalid");
    });
    if (view.pending) readStats(who);
    else syncStatControls(who);
  }

  function chooseProfile(who) {
    const panel = $(who), s = state[who], view = editor(s);
    if (s.strength >= 0) s.shape = Number(panel.querySelector("[data-build]").value);
    s.strength = Number(panel.querySelector("[data-band]").value);
    if (s.strength < 0) {
      view.custom ??= s.stats;
      s.stats = view.custom;
    } else {
      s.stats = generations[state.gen - 1].stats[s.strength][s.shape].slice();
    }
    view.pending = null;
    drawStats(who);
  }

  function side(who) {
    const s = state[who], mine = who === "mine", attack = !core.defendingSide(state, who);
    const label = marchLabel(who);
    const role = state.second ? "" : state.solo ? "solo march" : attack ? "rally" : "garrison";
    const qs = core.options(core.limits(state)).map(q => [q.key, tierLabel(q)]);
    if (isMixed(s)) qs.unshift(["mixed", qualityLabel(s)]);
    $(who).innerHTML = `<div class="side-head line">
        <h2 id="${who}-title">${label} ${role}</h2>
        <button class="quiet skills" type="button" data-skills aria-label="${label} skills">Skills</button></div>
      <div class="role-fields">
        <div class="line"><h3>Lead heroes</h3>
          ${mine && undo ? '<button class="text-btn" data-undo type="button">Restore previous march</button>' : ""}
        </div>
        <div class="hero-list lead-list">${s.leads.map((id,i) => heroPicker(who,"leads",id,i)).join("")}</div>
        ${state.solo ? "" : `<h3>Joiners</h3>
        <div class="hero-list joiner-list">${s.joiners.map((id,i) => heroPicker(who,"joiners",id,i)).join("")}</div>`}
        <div class="line troop-line">
          <button type="button" class="text-btn" data-troop-mix aria-haspopup="dialog"
            aria-label="${label} troop mix">Troop mix</button>
          <div class="troop-opts">
            <input data-total inputmode="numeric" aria-label="${label} troop count" value="${fmt(s.total)}">
            ${pick(label + " tier and FC", "data-quality", qs, isMixed(s) ? "mixed" : s.quality)}
          </div>
        </div>
        <div class="ratios">${unit.map((u,i) => `<label>
          <span>${dot(i)}${u}</span>
          <b><input type="number" step="0.1" min="0" max="100" data-ratio="${i}" value="${s.ratio[i]}"
            aria-label="${label} ${u.toLowerCase()} percent">%</b></label>`).join("")}</div>
        <div data-bar>${mixBar(s.ratio)}</div>
        ${core.quality(s).tier === 12 && s.skill !== 24
          ? `<button class="text-btn mix-note" data-skills type="button">T12 skills ${s.skill}</button>` : ""}
        ${statSection(who, label)}
      </div>`;
    drawStats(who);
  }

  function render() {
    $("solo").hidden = !!state.second;
    $("solo").setAttribute("aria-pressed", String(!!state.solo));
    $("vary-joiners").closest("label").hidden = !!state.solo;
    $("ranking").classList.toggle("solo", !!state.solo);
    $("attack").setAttribute("aria-pressed", String(!state.solo && !state.defending));
    $("defend").setAttribute("aria-pressed", String(state.defending));
    $("forecast-label").textContent = state.defending ? "Current hold chance" : "Current win chance";
    $("generation").value = state.gen + "-" + state.phase;
    for (const key of Object.keys(state.vary)) $("vary-" + key).checked = state.vary[key];
    const num = state.excluded.leads.length + state.excluded.joiners.length;
    $("roster").querySelector("span").textContent = num ? "Heroes · " + num + " excluded" : "Available heroes";
    side("mine");
    side("other");
    if (state.second) side("second");
    else $("second").replaceChildren();
    sequence.render();
  }

  function fail(message) {
    advisor.clear();
    if (state.second) sequence.pending();
    $("error").hidden = false;
    $("error").textContent = message;
    $("base-details").disabled = true;
    $("current").textContent = "—";
    $("results").hidden = true;
    $("search").disabled = true;
    $("search").querySelector("span").textContent = "Find counters";
  }
  // Keep only the latest valid edit if a target search is still running.
  let computing = false, queued = null;
  function submit(message) {
    if (computing) { queued = message; return; }
    computing = true;
    worker.postMessage(message);
  }
  function refresh(search = false) {
    version++;
    queued = null;
    active = null;
    if (advisor.active) {
      search = jumpToResults = false;
      advisor.pending();
    }
    $("error").hidden = $("results").hidden = $("warning").hidden = true;
    $("base-details").disabled = true;
    $("current").textContent = "—";
    if (state.second) sequence.pending(search);
    const canSearch = !!state.second || Object.values(state.vary).some(Boolean);
    $("search").disabled = !canSearch || search;
    $("search").querySelector("span").textContent = search && canSearch ? "Ranking…" : "Find counters";
    try {
      core.validate(state);
      const older = [state.mine, state.other, state.second].some(s => s && !s.leads.some(id => heroes[id].gen === state.gen));
      const preset = state.gen >= 15 && [state.mine, state.other, state.second].some(s => s && s.strength >= 0);
      if (older || (!canSearch && !advisor.active) || preset) {
        $("warning").hidden = false;
        $("warning").textContent = [
          !canSearch && !advisor.active && "The current matchup is scored. Select a change to find alternatives.",
          older && "At least one march has only older leads. Check the estimate against a simulator.",
          preset && (state.gen >= 18
            ? "Gen 18–19 presets use projected Gen 17 base stats and the selected heroes’ bonuses. Enter your own stats for a closer match."
            : "Gen 15–17 stat bands are projected from earlier generations. Enter your own stats for a closer match.")
        ].filter(Boolean).join(" ");
      }
      const message = {id: version, state, search: search && canSearch};
      if (advisor.active) message.advice = advisor.options;
      submit(message);
    } catch (e) {
      fail([state.mine, state.other, state.second].some(s => s && editor(s).pending)
        ? "Correct the highlighted stats or undo the edit to continue." : e.message);
    }
  }

  function connect() {
    $("status").classList.add("ready");
    $("status").textContent = model + " · #" + catalog.checkpoint;
    worker.onmessage = ({data}) => {
      computing = false;
      if (queued) {
        const next = queued;
        queued = null;
        submit(next);
      }
      if (data.id !== version) return;
      if (data.error) {
        fail(data.error);
        return;
      }
      active = data.result;
      if (state.second) return sequence.display(active);
      $("current").textContent = percent(active.current.p);
      $("base-details").disabled = false;
      $("search").querySelector("span").textContent = "Find counters";
      $("search").disabled = !Object.values(state.vary).some(Boolean);
      if (advisor.active) advisor.display(active);
      else if (active.picks) {
        drawResults();
        if (jumpToResults) showResults();
      }
      jumpToResults = false;
    };
    refresh(true);
  }
  function editRatio(who, input) {
    const values = editSplit($(who).querySelectorAll("[data-ratio]"), input);
    state[who].ratio = values;
    if (values.every(x => Number.isFinite(x) && x >= 0 && x <= 100))
      $(who).querySelector("[data-bar]").innerHTML = mixBar(values);
  }

  // Accept three rows in the displayed order, including a block copied
  // from a spreadsheet. Reject partial blocks without changing the march.
  function pasteStats(who, event) {
    if (!event.target.hasAttribute("data-stat")) return;
    const text = event.clipboardData.getData("text/plain").trim();
    if (/^\d+(\.\d+)?$/.test(text)) return;
    event.preventDefault();
    const parts = text.replace(/^(Infantry|Lancer|Marksman)\s*[–:-]?\s*/gim, "")
      .replace(/\s*%/g, "").split(/[\s/;]+/).map(value => value
        .replace(/^(\d{1,2}),([0-9]{3})\./, "$1$2.")
        .replace(/^(\d{1,2})\.([0-9]{3}),/, "$1$2.")
        .replace(",", "."));
    if (![1, 12].includes(parts.length) || !parts.every(x => /^\d{1,5}(\.\d{1,2})?$/.test(x))) {
      toast("Paste one percentage or 3 rows of 4 values.");
      return;
    }
    if (parts.length === 1) event.target.value = parts[0];
    else $(who).querySelectorAll("[data-stat]").forEach((input, i) => { input.value = parts[i]; });
    readStats(who);
    refresh();
  }

  for (const who of ["mine", "other", "second"]) {
    $(who).onclick = e => {
      if (e.target.closest("[data-skills]")) skillsDialog(who);
      if (e.target.closest("[data-troop-mix]")) {
        editTroops({core, state, who, label: marchLabel(who), unit, dot, tierLabel, fmt, pick,
          show, saveButtons, apply(patch) {
            Object.assign(state[who], patch);
            modal.close();
            side(who);
            $(who).querySelector("[data-troop-mix]").focus({preventScroll:true});
            refresh();
          }});
      }
      const basis = e.target.closest("[data-basis]");
      if (basis) {
        editor(state[who]).basis = basis.dataset.basis;
        drawStats(who);
      }
      if (e.target.closest("[data-restore-stats]")) {
        const view = editor(state[who]);
        Object.assign(state[who], view.pending.previous);
        view.pending = null;
        drawStats(who);
        refresh();
      }
      if (e.target.closest("[data-undo]") && undo) {
        Object.assign(state.mine, undo);
        undo = null;
        side("mine");
        refresh(true);
      }
    };
    $(who).onpaste = e => pasteStats(who, e);
    $(who).oninput = e => {
      const s = state[who], input = e.target;
      if (input.hasAttribute("data-stat")) readStats(who);
      else if (input.hasAttribute("data-ratio")) editRatio(who, input);
      else if (input.hasAttribute("data-total")) s.total = readCount(input.value);
      else return;
      refresh();
    };
    $(who).onchange = e => {
      const target = e.target, s = state[who];
      if (target.hasAttribute("data-total")) {
        if (Number.isInteger(s.total)) target.value = fmt(s.total);
        return;
      }
      if (target.dataset.group) {
        const {group, slot} = target.dataset;
        s[group][slot] = Number(target.value);
        if (group === "joiners") chosenJoiners.add(s.joiners);
        const item = target.closest(".hero");
        item.querySelector("b").textContent = name(target.value);
        if (group === "leads") drawStats(who);
      } else if (target.matches("[data-band], [data-build]")) {
        chooseProfile(who);
      } else if (target.hasAttribute("data-quality")) {
        if (target.value === "mixed") return;
        // A single tier replaces the mix but keeps exact class totals.
        if (s.composition && Number.isInteger(s.total) && s.total >= 1000 && s.total <= 10000000 &&
            s.ratio.every(v => Number.isFinite(v) && v >= 0 && v <= 100)) {
          const row = {key: target.value, counts: core.allocation(s).amounts};
          Object.assign(s, core.fromRows([row], core.options(core.limits(state))));
        } else Object.assign(s, {quality: target.value, mix: 0, composition: null});
        side(who);
        $(who).querySelector("[data-quality]").focus();
      } else return;
      refresh();
    };
  }
  for (const key of ["leads", "joiners", "ratio"]) {
    $("vary-" + key).onchange = e => {
      state.vary[key] = e.target.checked;
      refresh();
    };
  }
  $("generation").innerHTML = options(generations.flatMap(g => g.phases.map((_, phase) =>
    [g.gen + "-" + phase, "Gen " + g.gen + (g.phases.length > 1 ? (phase ? " · Late" : " · Early") : "")])));
  let singleSolo = state.solo;
  const draftKey = (gen, phase, double, solo = false) => [gen, phase, !!double, !!solo].join("-");
  function saveDraft() {
    drafts.set(draftKey(state.gen, state.phase, state.second, state.solo), state);
  }
  function changeTool(double) {
    if (double === !!state.second) return;
    saveDraft();
    const {gen, phase} = state;
    const solo = !double && singleSolo;
    state = drafts.get(draftKey(gen, phase, double, solo)) || fresh(gen, phase, double, solo);
    $(double ? "sequence-alerts" : "single-alerts").append($("warning"), $("error"));
    undo = null;
    jumpToResults = false;
    render();
  }
  $("load-single").onclick = () => {
    const single = drafts.get(draftKey(state.gen, state.phase, false)) || fresh(state.gen, state.phase, false);
    const next = core.doubleExample(single);
    try { core.validate(next); } catch (e) { toast("Check the single matchup. " + e.message); return; }
    show("Use single matchup?", "<p>Replace all three marches with the current Counter finder matchup for this generation. Both rallies start as copies of the attacking march.</p>", saveButtons);
    $("save").textContent = "Use matchup";
    $("save").onclick = () => {
      modal.close();
      state = next;
      render();
      refresh();
    };
  };
  function fresh(gen, phase, double, solo = false) {
    const next = core.example(gen, solo);
    next.phase = phase;
    next.mine.quality = next.other.quality = core.options(core.limits(next)).at(-1).key;
    if (!double) return next;
    // Give the example a stronger garrison so the reinforcement count matters.
    next.mine.strength = 1;
    next.mine.stats = generations[gen - 1].stats[1][0].slice();
    return core.doubleExample(next);
  }
  function setRole(match, defending, previousMarch = null) {
    // Double rallies keep the same march slots in both views. For singles
    // only untouched defaults follow the role. Custom picks stay with the player.
    if (!match.second && !match.solo && match.defending !== defending) {
      for (const march of [match.mine, match.other, previousMarch]) {
        if (march && !chosenJoiners.has(march.joiners)) {
          march.joiners = core.defaultJoiners(march === match.other ? !defending : defending);
        }
      }
    }
    match.defending = defending;
  }
  function changeGeneration(reset) {
    const key = $("generation").value;
    saveDraft();
    const [gen, phase] = key.split("-").map(Number);
    const next = fresh(gen, phase, state.second, state.solo);
    setRole(next, state.defending);
    state = reset ? next : drafts.get(draftKey(gen, phase, state.second, state.solo)) || next;
    undo = null;
    render();
    refresh(true);
  }
  $("generation").onchange = () => changeGeneration(false);
  $("reset").onclick = () => {
    show("Reset matchup?", "<p>Restore the example for this generation and clear its search limits.</p>", saveButtons);
    $("save").textContent = "Reset matchup";
    $("save").onclick = () => { modal.close(); changeGeneration(true); };
  };
  for (const id of ["solo", "attack", "defend"]) $(id).onclick = () => {
    const solo = id === "solo";
    if (solo !== !!state.solo) {
      saveDraft();
      const {gen, phase} = state;
      singleSolo = solo;
      state = drafts.get(draftKey(gen, phase, false, solo)) || fresh(gen, phase, false, solo);
      undo = null;
    } else if (state.defending === (id === "defend")) return;
    setRole(state, id === "defend", undo);
    render();
    refresh(true);
  };
  function showResults() {
    $("results").focus({preventScroll: true});
    $("results").scrollIntoView({block: "start"});
  }
  $("search").onclick = () => {
    if (active?.picks && !$("results").hidden) return showResults();
    jumpToResults = true;
    refresh(true);
  };
  $("base-details").onclick = () => verify(state.mine);

  function skillsDialog(who) {
    const s = state[who], q = core.quality(s);
    const defending = core.defendingSide(state, who);
    const widgets = s.widgets.slice();
    const others = core.eligible(state.gen).filter(id => heroes[id].lead && !s.leads.includes(id))
      .sort((a,b) => heroes[b].gen - heroes[a].gen || heroes[a].unit - heroes[b].unit);
    const ids = [...s.leads, ...others];
    const levels = Array.from({length: 11}, (_, i) => [i, i === 0 ? "None" : "Level " + i]);
    const row = id => `<div class="widget-row">
      <div><label for="widget-${id}">${name(id)}</label>
      <small id="effect-${id}"></small></div>
      ${pick(name(id) + " widget level", `id="widget-${id}" data-widget="${id}" aria-describedby="effect-${id}"`, levels, widgets[id])}
    </div>`;
    const maxSkill = state.solo ? 3 : 24;
    const settings = q.tier === 12 ? `<div class="field"><label for="skill">T12 skill total per class</label>
        <input id="skill" type="number" min="0" max="${maxSkill}" step="1" value="${s.skill}"></div>` : "";
    show(marchLabel(who) + " skills",
      `<div class="line widget-header"><h3>${roleName(defending)} widgets</h3>
          <label for="widget">Set all</label>
          ${pick("Set all lead widgets", 'id="widget"', [["","Mixed"], ...levels], "")}
       </div>
       <div id="widget-levels">
         ${s.leads.map(row).join("")}
         <div id="widget-effects" class="tint" aria-live="polite"></div>
         ${others.length ? `<details class="widget-others"><summary>Other lead heroes (${others.length})</summary>
           <p class="caption">These levels apply when you change leads or search for counters.</p>
           ${others.map(row).join("")}</details>` : ""}
       </div>
       <p class="caption">Set all changes every eligible lead in this march. Each level stays with its hero. Only the three active leads contribute widgets.</p>
       ${settings ? `<div class="fields">${settings}</div>` : ""}
       <p class="caption">${state.solo ? "Solo uses permanent equipment stats only. Lead" : "Lead and joiner"} expedition skills are level 5. Pets and city buffs are excluded.</p>
       <p role="alert" class="notice" hidden id="skill-error"></p>`, saveButtons);
    const all = $("widget");
    all.options[0].disabled = true;
    function update() {
      all.value = ids.every(id => widgets[id] === widgets[ids[0]]) ? widgets[ids[0]] : "";
      for (const id of ids) {
        $("widget-" + id).value = widgets[id];
        const effect = !state.solo && heroes[id].effects[widgets[id]];
        const label = $("effect-" + id);
        const applies = effect && effect[0] === Number(defending);
        label.classList.toggle("active", !!applies);
        label.textContent = effect ? roleName(effect[0]) + (applies ? " · " : " only · ") +
          "+" + effect[2] / 100 + "% " + attributes[effect[1]].toLowerCase()
          : widgets[id] ? "Permanent stats only" : "No widget";
      }
      const {factors} = core.statPlan({...s, widgets}, defending);
      $("widget-effects").textContent = "Current leads · " + widgetSummary(factors);
    }
    all.onchange = () => {
      for (const id of ids) widgets[id] = Number(all.value);
      update();
    };
    $("widget-levels").onchange = e => {
      const {widget} = e.target.dataset;
      if (widget) { widgets[widget] = Number(e.target.value); update(); }
    };
    update();
    $("save").onclick = () => {
      const skill = $("skill") ? readNumber($("skill")) : s.skill;
      if (!Number.isInteger(skill) || skill < 0 || skill > maxSkill) {
        $("skill-error").textContent = `T12 skill totals must be whole numbers from 0 to ${maxSkill}.`;
        $("skill-error").hidden = false;
        return;
      }
      Object.assign(s, {widgets, skill});
      modal.close();
      side(who);
      refresh();
    };
  }

  $("roster").onclick = () => {
    const pool = core.eligible(state.gen).sort((a,b) => heroes[b].gen - heroes[a].gen || name(a).localeCompare(name(b)));
    const excluded = structuredClone(state.excluded);
    let tab = "leads";
    show("Available heroes", `<p>Limit the heroes the search can use. Your entered march stays as the comparison.${state.solo ? "" : " A joiner can appear more than once. For the same passive skill, suggestions use the allowed joiner with the lowest hero ID."}</p>
      <div class="line"><div class="switch" role="group" aria-label="Hero pool">
        <button id="roster-leads" type="button">Leads</button><button id="roster-joiners" ${state.solo ? "hidden" : ""} type="button">Joiners</button>
      </div><button id="all" type="button" class="text-btn">Allow all</button></div>
      <div class="pool" id="pool"></div><p class="notice" id="pool-error" role="alert" hidden></p>`, saveButtons, "wide");
    function paint() {
      for (const name of ["leads", "joiners"]) $("roster-"+name).setAttribute("aria-pressed", String(name === tab));
      $("pool").innerHTML = pool.filter(i => tab === "joiners" || heroes[i].lead).map(i =>
        `<label><input type="checkbox" value="${i}" ${excluded[tab].includes(i) ? "" : "checked"}>
          <span>${name(i)}<small>${dot(heroes[i].unit)} Gen ${heroes[i].gen}</small></span></label>`).join("");
    }
    $("pool").onchange = e => {
      const id = Number(e.target.value);
      excluded[tab] = excluded[tab].filter(i => i !== id);
      if (!e.target.checked) excluded[tab].push(id);
    };
    $("roster-leads").onclick = () => { tab = "leads"; paint(); };
    $("roster-joiners").onclick = () => { tab = "joiners"; paint(); };
    $("all").onclick = () => { excluded[tab] = []; paint(); };
    $("save").onclick = () => {
      const missing = unit.findIndex((_,u) => !pool.some(i =>
        heroes[i].unit === u && heroes[i].lead && !excluded.leads.includes(i)));
      if (missing >= 0 || excluded.joiners.length === pool.length) {
        $("pool-error").textContent = "Allow at least one " + (missing < 0 ? "joiner." : unit[missing] + " lead.");
        $("pool-error").hidden = false;
        return;
      }
      state.excluded = excluded;
      modal.close();
      render();
      refresh();
    };
    paint();
  };

  function marchText(m, attacking, includeTroops = true) {
    const source = attacking !== state.defending ? state.mine : state.other;
    return [(state.solo ? (attacking ? "Solo attack" : "Solo defense") : attacking ? "Rally" : "Garrison") + " · Gen " + state.gen, m.leads.map(name).join(" / "),
      (state.solo ? "Permanent equipment only – " : "Widgets – ") + m.leads.map(id => source.widgets[id]).join(" / "),
      ...(state.solo ? [] : ["Joiners – " + m.joiners.map(name).join(", ")]), "I/L/M – " + m.ratio.join(" / "),
      ...(includeTroops ? troopLines(source, m.ratio) : [])].join("\n");
  }

  function drawResults() {
    const {picks, current, count, ms} = active;
    $("results").hidden = false;
    $("timing").textContent = fmt(count) + (count === 1 ? " march · " : " marches · ") + Math.round(ms) + " ms";
    const note = $("decision");
    note.hidden = picks.length && picks[0].p > current.p;
    note.textContent = count === 1 ? "No other march fits these limits. Allow more heroes or a different ratio."
      : !picks.length ? `Your current march leads by more than ${counterWindowPoints} points.`
      : "Your current march has the highest estimate. These are the closest alternatives.";
    $("ranking").hidden = !picks.length;
    $("ranking").innerHTML = `<div class="result heading"><span>#</span><span>Lead heroes</span>${state.solo ? "" : "<span>Joiners</span>"}
      <span>Troop ratio</span><span>${state.defending ? "Hold" : "Win"} chance</span><span></span></div>` +
      picks.map((m,i) => {
        const gain = (m.p - current.p) * 100;
        const text = Math.abs(gain) < 0.05 ? "Even" : (gain > 0 ? "+" : "−") + Math.abs(gain).toFixed(1) + " pts";
        return `<div class="result candidate">
          <span class="rank">${i+1}</span>
          <div class="choice"><b>${names(m.leads)}</b></div>
          ${state.solo ? "" : `<div class="supports">${names(m.joiners)}</div>`}
          <div class="split"><b>${m.ratio.join(" / ")}</b>${mixBar(m.ratio)}</div>
          <div class="probability"><b>${percent(m.p)}</b><small class="${gain > 0.05 ? "positive" : ""}">${text}</small></div>
          <div class="actions">
            <button type="button" class="quiet" data-copy="${i}" title="Copy march" aria-label="Copy march ${i+1}">Copy</button>
            <button type="button" class="secondary" data-apply="${i}" aria-label="Use march ${i+1}">Use</button>
            <button type="button" class="secondary tint" data-verify="${i}" aria-label="Verify march ${i+1}">Verify</button>
          </div></div>`;
      }).join("");
  }
  $("ranking").onclick = e => {
    const b = e.target.closest("button");
    if (!active?.picks || !b) return;
    if (b.hasAttribute("data-copy"))
      copy(marchText(active.picks[b.dataset.copy], !state.defending), "March copied");
    if (b.hasAttribute("data-verify")) verify(active.picks[b.dataset.verify]);
    if (b.hasAttribute("data-apply")) {
      const {leads, joiners, ratio} = active.picks[b.dataset.apply];
      undo = {leads: state.mine.leads, joiners: state.mine.joiners, ratio: state.mine.ratio};
      Object.assign(state.mine, structuredClone({leads, joiners, ratio}));
      if (state.vary.joiners || chosenJoiners.has(undo.joiners)) chosenJoiners.add(state.mine.joiners);
      side("mine");
      refresh(true);
      $("mine").scrollIntoView({block: "nearest"});
      toast("Updated your march");
    }
  };

  function verify(m, change = "") {
    const payload = core.payload(state,m), json = JSON.stringify(payload,null,2);
    const yours = state.defending ? "defender" : "attacker";
    function summary(key) {
      const s = payload[key], pick = key === yours ? m : state.other;
      const stats = [s.stats.inf, s.stats.lanc, s.stats.mark];
      const troops = s.troop_rows.filter(r => r.count).map(r =>
        fmt(r.count) + " " + r.unit + " " + r.tier.toUpperCase().replace("_"," ")).join(" · ");
      return [marchText(pick, key === "attacker", false), troops,
        ...stats.map((row,i) => unit[i] + " – " + row.join(" / ")),
        s.troop_rows.some(r => r.tier.startsWith("t12")) ?
          "T12 total levels – " + Object.values(s.t12_skill_levels).join(" / ") : ""].filter(Boolean).join("\n");
    }
    const text = [state.solo ? "Solo · Rally mode off · Sync hero stats off · Skills 5/5/5/0" : "Rally mode on · Sync hero stats off · Skills 5/5/5/0 · Joiners 5",
      state.solo ? "Permanent stats only. Order is attack / defense / lethality / health." : "Battle stats include command, permanent bonuses and active widget skills. Leave skill 4 off. Order is attack / defense / lethality / health.",
      summary("attacker"), summary("defender")].join("\n\n");
    show("Verify matchup", `${change ? `<p class="stat-change"><b>${change}</b></p>` : ""}
      <p>Open a fresh <a id="manual" target="_blank" rel="noopener noreferrer">WOS Sim tab</a> to enter both marches manually, or use the optional bookmark below. The external simulator may give different results.</p>
      <div class="button-row">
        <button type="button" class="secondary" id="copy-battle">Copy both marches</button>
        <button type="button" class="secondary" id="case-json">Export JSON</button>
      </div>
      <details class="instructions">
        <summary>Fill the simulator with a bookmark</summary>
        <p>WOS Sim opens saved runs. For a new setup, this optional bookmark fills the form in your browser.</p>
        <ol>
          <li>Once, drag <a class="bookmark" id="bookmark" draggable="true">Fill WOS Sim</a> to your bookmarks bar.</li>
          <li>Open the setup link below. Close the site tour if it appears.</li>
          <li>Click the saved bookmark, confirm and review the fields. Then click <b>Simulate</b> yourself.</li>
        </ol>
        <p class="caption">The link includes both marches and their stats. WOS Sim can read these details and the link can remain in your browser history. The bookmark only fills fields on the setup page.</p>
        <a class="primary" id="handoff" target="_blank" rel="noopener noreferrer">Open setup link</a>
        <button type="button" class="text-btn" id="copy-link">Copy setup link</button>
      </details>
      <div class="summary" id="summary"></div>`, "", "wide");
    $("summary").textContent = text;
    $("manual").href = simulatorHome;
    $("handoff").href = setupLink(payload);
    $("bookmark").href = bookmarkLink();
    $("bookmark").onclick = e => { e.preventDefault(); toast("Drag this link to your bookmarks bar"); };
    $("copy-link").onclick = () => copy($("handoff").href, "Setup link copied");
    $("copy-battle").onclick = () => copy(text, "Both marches copied");
    $("case-json").onclick = () => {
      const a = document.createElement("a");
      a.download = "wos-gen-" + state.gen + "-matchup.json";
      a.href = URL.createObjectURL(new Blob([json], {type:"application/json"}));
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
  }

  const sequence = createDoubleUI({core, catalog, options, names, mixBar, fmt, percent, troopLines,
    matchup: () => state, render, refresh, copy, show, marchLabel});
  const advisor = createAdvisor({core, unit, attributes, names, dot, qualityLabel, show,
    matchup: () => state, refresh, verify, changeTool});
  $("help").onclick = () => state.second ? sequence.help() : advisor.active ? advisor.help() : show("How it works", `
    <h3>Set both marches</h3>
    <p>Each generation opens an editable example. Choose Solo for two individual marches without joiners or active widget skills. Rally and Garrison use four joiners per side. Set widget levels and T12 skills under Skills.</p>
    <h3>Troop mix</h3>
    <p>Enter a troop count and ratio in 0.1% steps for each quality, or enter exact counts by class. The main card shows rounded percentages. Changing the ratio scales the mix within each class. A new class uses the overall mix. Choosing one tier on the main card replaces the mix.</p>
    <h3>Set stats for each side</h3>
    <p>Choose a stat band and build for a starting point. Lower, Middle and Upper use estimated player profiles for this generation. High is a synthetic high-investment example. Early generations are less certain.</p>
    <p><b>Base</b> excludes hero bonuses. <b>Permanent</b> adds lead command and permanent widget stats. <b>Battle</b> also applies the active rally or garrison skills to all three classes. Skills on the same stat add together before multiplying the stat including its starting 100%.</p>
    <p>For a report, set the role, heroes and levels first. Select Battle and paste all 12 percentages into any cell. Use infantry, lancer and marksman rows with attack, defense, lethality and health in each. The editor removes the known bonuses to estimate Base. Other report buffs stay in that estimate.</p>
    <p>Switching views keeps the same matchup. A change to a lead, role or widget keeps Base and recalculates Battle. Each march remembers a level per hero. Use Skills to set levels for other leads before searching. Choose Custom to restore your last manual entry.</p>
    <h3>Find a counter</h3>
    <p>${model} estimates your win chance against the opposing march. Choose what can change and limit the available heroes. When changing leads, the search keeps one current-generation lead if available. It samples combinations and refines the strongest ones. Ratio-only search checks all whole percentages and narrow lancer splits.</p>
    <h3>Check the result</h3>
    <p>The list shows up to six alternatives within ${counterWindowPoints} percentage points of the best estimate. The search includes your current march. When two suggestions use the same heroes, at least one troop share differs by 3 points or more. Gains compare each option with your current march. Choose Verify to check a close call in a simulator.</p>
    <h3>What is included</h3>
    <p>${model} checkpoint ${catalog.checkpoint} covers solo and rally combat, Gen 1–${generations.length}. Each lead has max command, three level-5 expedition skills and its own widget level. The four joiners contribute level-5 skills only. Equivalent joiners receive the same score. Your selected names stay in the setup and export.</p>
    <p>The model loads once and scores on your device. The page never uploads your march inputs for scoring. Reloading clears your edits. Opening an external setup link shares the selected matchup with that page.</p>
    <p class="caption">WOS Nerds is a community project. The estimates can differ from actual battles.</p>`);
  render();
  connect();
}

function load() {
  let worker;
  const timeout = setTimeout(failed, 30000);
  function failed() {
    clearTimeout(timeout);
    worker?.terminate();
    $("workspace").hidden = true;
    $("loading").hidden = false;
    $("loading-message").textContent = "Couldn’t load the model. Check your connection and try again in a current browser.";
    $("retry").hidden = false;
    $("retry").onclick = () => location.reload();
  }
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), {type: "module"});
    worker.onerror = failed;
    worker.onmessage = ({data}) => {
      clearTimeout(timeout);
      if (!data.catalog) return failed();
      try {
        start(worker, data.catalog, data.weightsIntegrity);
        $("loading").hidden = true;
        $("workspace").hidden = false;
      } catch (error) {
        console.error(error);
        failed();
      }
    };
  } catch {
    failed();
  }
}

load();
