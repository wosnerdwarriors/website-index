export function createAdvisor({core, unit, attributes, names, dot, qualityLabel, show, matchup, refresh, verify, changeTool}) {
  const $ = id => document.getElementById(id);
  const options = {mode:"target", amount:50, limit:500, band:-2};
  let active = false, expanded = false, rank = "exact", result;
  const isTarget = () => options.mode === "target";
  const setPressed = (id, yes) => $(id).setAttribute("aria-pressed", String(yes));
  const namesOf = i => [unit[Math.floor(i/4)], attributes[i%4].toLowerCase()];
  const stat = i => namesOf(i).join(" ");
  const points = n => Number(n.toFixed(2)).toLocaleString("en-US", {maximumFractionDigits:2});
  const chance = p => p > 0.99995 ? ">99.99%" : p < 0.00005 ? "<0.01%" : (100*p).toFixed(2) + "%";
  function delta(value) {
    if (isTarget()) return "+" + value.amount.toFixed(1) + "%";
    const gain = value.gain * 100;
    if (Math.abs(gain) < 0.005) return "≈0 pts";
    return (gain > 0 ? "+" : "−") + Math.abs(gain).toFixed(2) + " pts";
  }
  function toggleEditor(yes) {
    expanded = yes;
    $("matchup").hidden = active && !expanded;
    $("edit-matchup").setAttribute("aria-expanded", String(expanded));
    $("edit-matchup").querySelector("span").textContent = expanded ? "Hide editor" : "Edit matchup";
  }

  const tabs = [$("finder-tab"), $("advisor-tab"), $("double-tab")];
  function selectTool(index) {
    if (tabs[index].getAttribute("aria-selected") === "true") return;
    active = index === 1;
    const double = index === 2;
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(index === i));
      tab.tabIndex = index === i ? 0 : -1;
    });
    $("advisor").hidden = $("matchup-summary").hidden = !active;
    $("finder").hidden = index !== 0;
    $("double").hidden = !double;
    $("page-title").textContent = tabs[index].textContent.trim();
    document.title = $("page-title").textContent + " · WOS Nerds";
    $("subtitle").hidden = index === 0;
    $("subtitle").textContent = active ? "Estimate how each stat affects your current march." : "";
    changeTool(double);
    toggleEditor(active && !$("error").hidden);
    refresh(index === 0);
  }
  tabs.forEach((tab, index) => {
    tab.onclick = () => selectTool(index);
    tab.onkeydown = event => {
      const next = {ArrowLeft:(index+2)%3, ArrowRight:(index+1)%3, Home:0, End:2}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTool(next);
      tabs[next].focus();
    };
  });

  $("edit-matchup").onclick = () => toggleEditor(!expanded);
  function changeMode(mode) {
    if (mode === options.mode) return;
    options.mode = mode;
    $("target-options").hidden = !isTarget();
    $("fixed-options").hidden = isTarget();
    setPressed("target-mode", isTarget());
    setPressed("fixed-mode", !isTarget());
    refresh();
  }
  $("fixed-mode").onclick = () => changeMode("fixed");
  $("target-mode").onclick = () => changeMode("target");
  const amounts = document.querySelectorAll("[data-amount]");
  for (const button of amounts) button.onclick = () => {
    options.amount = Number(button.dataset.amount);
    for (const b of amounts) b.setAttribute("aria-pressed", String(b === button));
    refresh();
  };
  $("panel-band").onchange = e => { options.band = Number(e.target.value); refresh(); };
  $("stat-limit").onchange = e => { options.limit = Number(e.target.value); refresh(); };
  for (const scope of ["exact","panel"]) $("rank-" + scope).onclick = () => {
    rank = scope;
    if (result) drawTable();
  };

  function pending() {
    result = null;
    $("advice-results").hidden = true;
    $("advice-status").textContent = "Comparing all 12 stats…";
    const state = matchup();
    for (const id of ["mine", "other"]) {
      const s = state[id], attacking = (id === "mine") !== state.defending;
      const title = (id === "mine" ? "Your " : "Opponent ") + (state.solo ? "solo march" : attacking ? "rally" : "garrison");
      const ratio = s.ratio.every(Number.isFinite) ? s.ratio.join(" / ") : "Check ratio";
      $("brief-" + id).innerHTML = `<div><small>${title} · ${qualityLabel(s)} · ${ratio}</small>
        <strong>${names(s.leads)}</strong></div>`;
    }
  }

  function order(scope) {
    return result.rows.slice().sort((a,b) => {
      const l = a[scope], r = b[scope];
      if (l.reason || r.reason) return Number(!!l.reason) - Number(!!r.reason) || a.index - b.index;
      return (isTarget() ? l.amount - r.amount : r.gain - l.gain) || a.index - b.index;
    });
  }
  function reason(value) {
    switch (value.reason) {
      case "unreached": return value.limit ? "Not reached" : "At limit";
      case "ceiling": return "At win ceiling";
      case "absent": return "No troops";
      case "limit": return "Over stat limit";
    }
  }
  function highlight(scope) {
    const exact = scope === "exact", state = matchup();
    const base = exact ? result.current.p : result.average;
    const label = exact ? "This opponent" : `Across Gen ${state.gen} · ${result.count} opponents`;
    const available = order(scope).filter(row => !row[scope].reason && (isTarget() || row[scope].gain >= 0.00005));
    const [first, second] = available;
    let title, change = "", forecast = chance(base), note;
    if (first) {
      const choice = first[scope];
      title = stat(first.index);
      change = delta(choice);
      forecast += ` → <b>${chance(choice.p)}</b>`;
      note = second ? `${delta(second[scope]) === change ? "Tied at display precision" : "Next"} · ${stat(second.index)} ${delta(second[scope])}`
        : "One stat meets the comparison.";
    } else {
      const capped = result.rows.every(r => ["absent","limit"].includes(r[scope].reason) || r[scope].limit === 0);
      title = capped ? "Stat limit reached" : !isTarget() ? "No clear gain"
        : base >= 0.99 ? "Too close to 100%" : "Target not reached";
      note = capped ? "Check the entered base stats." : !isTarget() ? "No increase adds 0.005 win-rate points or more."
        : base >= 0.99 ? "A full extra point needs more headroom." : "Try a larger limit or a closer matchup.";
    }
    return `<article class="card spotlight ${scope}">
      <div class="scope-name">${label}
        ${exact ? "" : `<button type="button" class="text-btn" id="panel-detail" title="View how many fights fall in each win-chance range" aria-label="${result.distribution[2]} close fights at 40–60% win chance. View opponent distribution">
          ${result.distribution[2]} close</button>`}</div>
      <div class="line"><h2>${title}</h2><strong>${change}</strong></div>
      <div class="forecast-line">${forecast} <span>${exact ? "win chance" : "average win chance"}</span></div>
      <p>${note}</p></article>`;
  }

  function drawTable() {
    const target = isTarget();
    const rows = order(rank);
    const gen = matchup().gen;
    const best = {exact: order("exact")[0].exact, panel: order("panel")[0].panel};
    setPressed("rank-exact", rank === "exact");
    setPressed("rank-panel", rank === "panel");
    $("rank-panel").textContent = "Gen " + gen;
    $("advice-title").textContent = target ? "Increase needed for +1 win-rate point" :
      `Win-rate change from +${options.amount}% to one stat`;
    const large = target && rows.some(row => row.exact.amount > 100 || row.panel.amount > 100);
    $("advice-note").textContent = (matchup().solo ? "Solo uses permanent stats only. " : "Upgrades add to Base before widget skills. ") + (target
      ? "Smaller is better. 1× is the lowest increase in each column." +
        (large ? " Dotted estimates exceed +100% and are less reliable." : "")
      : "Larger gains are better. Changes are in percentage points of win chance.");
    function cell(row, scope) {
      const v = row[scope], first = best[scope];
      if (v.reason) return `<div role="cell" class="stat-gain unavailable"${v.limit ? ` title="Target not reached by +${points(v.limit)}%"` : ""}>${reason(v)}</div>`;
      const fraction = target ? first.amount / v.amount : first.gain > 0 ? Math.max(0, v.gain) / first.gain : 0;
      const bestClass = fraction === 1 && (target || v.gain >= 0.00005) ? " top-stat" : "";
      const caution = target && v.amount > 100;
      const description = (caution ? "Large estimate · Verify before upgrading · " : "") +
        "Battle stat " + points(v.after) + "% · " +
        chance(v.p) + (scope === "exact" ? " win chance" : " average win chance");
      return `<div role="cell" class="stat-gain${bestClass}${caution ? " large-estimate" : ""}" title="${description}">
        <i class="efficiency" aria-hidden="true"><i style="width:${100*fraction}%"></i></i>
        <b>${delta(v)}</b>${target ? `<small>${(v.amount / first.amount).toFixed(v.amount < 10 * first.amount ? 2 : 1)}×</small>` : ""}
        </div>`;
    }
    $("advice-rows").innerHTML = `<div class="advice-row column-labels" role="row">
      <span role="columnheader">Stat</span><span role="columnheader">This opponent</span>
      <span role="columnheader">Gen ${gen} average</span><span role="columnheader">Verify</span></div>` +
      rows.map(row => {
        const [type, name] = namesOf(row.index);
        const verifyLabel = `Verify ${stat(row.index)} against this opponent`;
        const button = row.exact.reason ? "" :
          `<button type="button" class="quiet icon" data-check-stat="${row.index}"
             title="${verifyLabel}" aria-label="${verifyLabel}">↗</button>`;
        return `<div class="advice-row stat-row" role="row" data-stat-index="${row.index}">
          <div class="stat-label" role="rowheader">${dot(Math.floor(row.index/4))}<span><b>${type} ${name}</b>
            <small>Battle ${points(row.before)}%</small></span></div>
          ${cell(row,"exact")}${cell(row,"panel")}<div role="cell">${button}</div>
        </div>`;
      }).join("");
  }

  function display(data) {
    result = data;
    $("advice-status").textContent = "";
    $("highlights").innerHTML = highlight("exact") + highlight("panel");
    drawTable();
    const target = isTarget();
    const group = $("panel-band").selectedOptions[0].textContent;
    const [loss, , close, , win] = data.distribution;
    const panelInfo = `${group} · ${data.count-loss-win} of ${data.count} synthetic opponents start between 10% and 90% win chance, including ${close} close fights at 40–60%.`;
    const detail = target ? "Estimates use 0.1-point steps near the target. Use caution for small troop shares."
      : "Small or negative gains can reflect model error.";
    $("advice-caption").textContent = `${panelInfo} ${detail} Verify compares the changed march with the entered opponent.`;
    $("advice-results").hidden = false;
  }

  $("highlights").onclick = e => {
    if (!result || !e.target.closest("#panel-detail")) return;
    const labels = ["10% or less","Over 10% to under 40%","40% to 60%","Over 60% to under 90%","90% or more"];
    const [loss, , close, , win] = result.distribution;
    show("Generation opponents", `<h3>Gen ${matchup().gen} · ${$("panel-band").selectedOptions[0].textContent}</h3>
      <p>Your estimated win chance before any increase, across ${result.count} synthetic opponents.</p>
      <div class="distribution">${result.distribution.map((n,i) => `<div>
        <span>${labels[i]}</span><i class="efficiency"><i style="width:${100*n/result.count}%"></i></i><b>${n}</b></div>`).join("")}</div>
      <p>${close} fights start near even odds (40–60%). The wider 10–90% range includes ${result.count-loss-win}. Averages include every opponent. One-sided fights can make the average benefit of an upgrade look small.</p>
      <p class="caption">Similar strength matches troop count, tier, FC, troop mix, T12 skills and widget levels by class. It varies leads, joiners, ratios and base stats. With All stat bands, each band has equal weight and includes 20 examples of each build.</p>`);
  };
  $("verify-base").onclick = () => verify(matchup().mine);
  $("advice-rows").onclick = e => {
    const button = e.target.closest("[data-check-stat]");
    if (!button || !result) return;
    const row = result.rows[Number(button.dataset.checkStat)];
    const state = matchup(), mine = core.increased(state.mine, row.index, row.exact.amount);
    const change = `+${points(row.exact.amount)}% base ${stat(row.index)} · Battle ${points(row.before)}% → ${points(row.exact.after)}%`;
    verify(mine, change);
  };

  function help() {
    show("Reading the stat advisor", `<h3>One change at a time</h3>
      <p>The advisor uses the march you entered. It holds heroes, joiners, troop numbers and all other stats fixed. Choose Use on a suggested counter to study that march.</p>
      <p>Upgrades add to Base. Battle shows the effective value after command and widget bonuses. The advisor applies active widget multipliers to each upgrade.</p>
      <h3>Fixed stat increase</h3>
      <p>+50% takes a base stat from 1,000% to 1,050%. A 30% widget bonus makes that a 65-point increase in Battle. A change from 50% to 52% win chance is a gain of two percentage points.</p>
      <h3>+1 win-rate point</h3>
      <p>For a 50% starting chance, the target is 51%. The model checks increasing amounts up to your limit, then narrows the first crossing it finds to 0.1 stat points. A 2.5× result takes two and a half times as many stat points as the top estimate.</p>
      <p>The model can miss a narrow peak. It can also overestimate the effect of large increases or upgrades for a class with very few troops. The dotted underline flags increases above +100% for extra review.</p>
      <p>“Not reached” means the search found no crossing within the range. A class with zero troops has no effect. Base percentages stop at 10,000. Near 100% a full extra point may be impossible.</p>
      <h3>This opponent and the generation</h3>
      <p>The first column uses the exact opponent. The second uses the same fixed set of opposing marches for every increase. The target there is a one-point gain in <b>average</b> win chance.</p>
      <p>Similar strength matches your troop count, quality, mix and widget levels by class. It varies lineups, ratios and builds around your base stat levels. With All stat bands, each of the four bands has equal weight. Each includes balanced, lancer and marksman builds. The sample respects the selected season’s unlocks.</p>
      <p>These are synthetic comparisons. They do not measure how common each opponent is. The bars compare efficiency within each column. Longer is better in both modes. Close rankings can reverse in simulation. Check material costs and actual upgrade bundles separately.</p>`);
  }
  $("advisor-help").onclick = help;

  return {
    get active() { return active; },
    options, pending, display, help,
    clear() { result = null; $("advice-results").hidden = true; $("advice-status").textContent = ""; }
  };
}
