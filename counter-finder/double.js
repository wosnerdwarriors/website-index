export function createDoubleUI({core, catalog, options, names, mixBar, fmt, percent, troopLines,
                         matchup, render, refresh, copy, show, marchLabel}) {
  const $ = id => document.getElementById(id);
  const scope = [["both", "Both rallies"], ["mine", "First rally"], ["second", "Second rally"]];
  const conditions = [[-1, "Mix · 0–4"], ...Array.from({length:6}, (_, i) =>
    [i, i === 5 ? "5 · Stress test" : i === 1 ? "1 march" : i + " marches"])];
  const split = r => r.every(Number.isFinite) ? r.join(" / ") : "Check ratio";
  const switches = [["mine", "first-march"], ["second", "second-march"]];
  let editing = "mine", cached;
  const frequency = value => (100 - value) + "% single · " + value + "% double";
  function showFrequency(value) {
    $("double-share").value = value;
    $("double-share").setAttribute("aria-valuetext", frequency(value));
    $("double-share-value").value = value + "%";
    $("mix-caption").textContent = frequency(value) + ". Singles use the first rally. Reinforcements apply only to doubles.";
  }
  $("double-share").oninput = e => {
    const s = matchup();
    s.doubleShare = e.target.valueAsNumber;
    showFrequency(s.doubleShare);
    if (cached?.candidates) display(cached);
    else if (cached) refresh(true);
  };
  function switchRally() {
    const s = matchup();
    for (const [key, id] of switches) {
      const current = editing === key;
      $(key).hidden = s.second ? !current : key === "second";
      if (!s.second) continue;
      const m = s[key];
      $(id).setAttribute("aria-pressed", String(current));
      $(id).innerHTML = `<span>${marchLabel(key)}<small>${split(m.ratio)}</small></span>`;
      $(id).title = names(m.leads);
    }
  }
  for (const [key, id] of switches) $(id).onclick = () => {
    editing = key;
    switchRally();
  };
  $("reverse").onclick = () => {
    const s = matchup();
    [s.mine, s.second] = [s.second, s.mine];
    render();
    refresh();
  };
  function configure() {
    const s = matchup();
    cached = null;
    switchRally();
    if (!s.second) return;
    $("members").innerHTML = options(Array.from({length:7}, (_, i) => [i+6, i+6]), s.members);
    $("arrivals").innerHTML = options(conditions, s.arrivals);
    $("sequence-target").innerHTML = options(scope, s.target);
    $("rally-target").hidden = s.defending;
    $("hold-rates").hidden = $("garrison-mix").hidden = $("mix-caption").hidden = !s.defending;
    $("levels-title").textContent = s.defending ? "Double hold by reinforcing marches" : "Reinforcing marches between hits";
    $("sequence-label").textContent = s.defending ? "Expected hold" : "Capture in two hits";
    $("subtitle").textContent = s.defending ? "Find one garrison ratio for single and double rallies." : "Compare two rallies against one garrison.";
    if (s.defending) showFrequency(s.doubleShare);
  }
  for (const [id, key] of [["members","members"], ["arrivals","arrivals"], ["sequence-target","target"]])
    $(id).onchange = e => {
      matchup()[key] = key === "target" ? e.target.value : Number(e.target.value);
      refresh();
    };
  $("compare-ratios").onclick = () => refresh(true);
  function pending(search) {
    cached = null;
    switchRally();
    $("sequence-results").hidden = true;
    $("single-hold").textContent = $("double-hold").textContent = $("sequence-p").textContent = "—";
    $("sequence-levels").replaceChildren();
    $("compare-ratios").disabled = $("copy-sequence").disabled = true;
    $("compare-ratios").firstChild.nodeValue = search ? "Comparing… " : "Compare ratios ";
    const i = matchup().arrivals;
    $("sequence-note").textContent = (i === -1
      ? "Mix weights for 0–4 marches are 5%, 25%, 40%, 25% and 5%. Five is a separate stress test."
      : i === 5 ? "Five marches is a stress test outside the usual training range."
      : "This estimate assumes exactly " + i + (i === 1 ? " march arrives." : " marches arrive.")) +
      " Results are model estimates. Small differences can change in simulation.";
  }
  function display(result) {
    const s = matchup();
    if (s.defending && s.doubleShare !== result.doubleShare) result = core.garrison(result, s.doubleShare);
    cached = result;
    const {current, picks, count, ms} = result;
    $("sequence-p").textContent = percent(current.p);
    if (s.defending) {
      $("single-hold").textContent = percent(current.single);
      $("double-hold").textContent = percent(current.both);
    }
    $("sequence-levels").innerHTML = current.levels.map((p, i) =>
      `<div class="${i === s.arrivals ? "tint" : ""}"><small>${i}${i === 5 ? " · Test" : ""}</small>
        <b>${percent(p)}</b></div>`).join("");
    $("compare-ratios").disabled = $("copy-sequence").disabled = false;
    $("compare-ratios").firstChild.nodeValue = "Compare ratios ";
    if (!picks) return;
    const target = s.defending ? "other" : s.target;
    const results = $("sequence-results");
    results.hidden = false;
    results.innerHTML = `<div class="line"><h2>${picks.length ? "Stronger ratios" : "Current setup leads"}</h2>
      <span>${fmt(count)} ratios · ${Math.round(ms)} ms</span></div>
      <p class="caption">${s.defending ? "Garrison · Ranked by expected hold" : target === "both" ? "One ratio for both rallies" : marchLabel(target)}
      · Infantry / Lancer / Marksman · Heroes and stats stay fixed.</p>` +
      picks.map(({ratio, p, single, both}, i) => {
        const gain = (p - current.p) * 100;
        return `<div class="sequence-pick"><span>${split(ratio)}${mixBar(ratio)}</span>
          ${s.defending ? `<div class="pick-holds"><span>Single <b>${percent(single)}</b></span><span>Double <b>${percent(both)}</b></span></div>` : ""}
          <strong>${percent(p)}</strong><span>${gain < .01 ? "&lt;0.01" : "+" + gain.toFixed(2)} pts</span>
          <button type="button" class="secondary" aria-label="Use ratio ${split(ratio)}" data-use-ratio="${i}">Use</button></div>`;
      }).join("");
    for (const button of results.querySelectorAll("[data-use-ratio]")) button.onclick = () => {
      const {ratio} = picks[button.dataset.useRatio];
      for (const key of target === "both" ? ["mine", "second"] : [target]) s[key].ratio = ratio.slice();
      render();
      refresh();
    };
  }
  $("copy-sequence").onclick = () => {
    const s = matchup();
    const lines = [(s.defending ? "Garrison" : "Double rally") + " · " + $("generation").selectedOptions[0].textContent,
      ...(s.defending ? [frequency(s.doubleShare) + " · Singles use the first rally",
        "Single hold " + $("single-hold").textContent + " · Double hold " + $("double-hold").textContent] : []),
      s.members + " garrison members · Reinforcements " + $("arrivals").selectedOptions[0].textContent,
      (s.arrivals === -1 ? "0–4 marches weighted 5/25/40/25/5%\n" : "") +
        $("sequence-label").textContent + " · " + $("sequence-p").textContent + " estimated",
      "Infantry / Lancer / Marksman · Battle stats include active widgets (attack, defense, lethality, health)"];
    for (const key of ["mine", "second", "other"]) {
      const m = s[key], q = core.quality(m);
      lines.push("", marchLabel(key) + " · " + names(m.leads), "Joiners – " + names(m.joiners),
        fmt(m.total) + " troops · " + split(m.ratio), ...troopLines(m),
        "Widgets " + m.leads.map(id => m.widgets[id]).join(" / ") + (q.tier === 12 ? " · T12 skills " + m.skill : ""),
        ...core.battleStats(m, core.defendingSide(s, key)).map(row => row.join(" / ")));
    }
    copy(lines.join("\n"), s.defending ? "Garrison setup copied" : "Double rally setup copied");
  };
  function help() {
    show("Double rally", `<h3>Set three marches</h3>
      <p>The example uses two Middle rallies against an Upper garrison. Choose Use single matchup to copy the attacking march twice and keep its opponent. Select First rally or Second rally to edit each independently. Swap order exchanges the entire marches.</p>
      <p>Each march has its own widget levels. Both rallies use rally skills and the garrison uses defensive skills in both views. Base excludes lead bonuses. Permanent includes command and permanent widget stats. Battle includes the active skills as well. Choose Battle to paste report values once the leads and levels are set.</p>
      <h3>Choose a reinforcement scenario</h3>
      <p>The estimate uses two attacks on the same garrison. One successful attack captures it. The garrison has to hold both. The member count includes the lead. The model splits each troop quality evenly among members, with small supplemental stacks assigned to the lead. Reinforcements can only replace losses.</p>
      <p>Mix uses 5%, 25%, 40%, 25% and 5% for zero through four arrivals. Five is a separate stress test. You choose the timing scenario.</p>
      <h3>Optimize a garrison</h3>
      <p>Set Double rally frequency to the share of attacks you expect to come in pairs. At 0% only the first rally counts. At 100% the garrison must hold both. At 25% the expected hold rate gives 75% weight to singles and 25% to doubles. Reinforcements affect only doubles.</p>
      <p>Choose Compare ratios to score each split for both scenarios. Move the slider to update the ranking. Check both hold rates before choosing a ratio.</p>
      <h3>Compare ratios</h3>
      <p>Rally compares a shared split or changes one attack. Garrison changes only its own split. The search samples 30–77% infantry with narrow and balanced lancer and marksman shares. Small estimated gains are uncertain.</p>
      <p>${catalog.label} estimates both single and double rallies on this device. This tab has separate edits. Copy setup saves all three marches to your clipboard. Reloading clears all edits.</p>`);
  }
  return {render:configure, pending, display, help};
}
