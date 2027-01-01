export const simulatorHome = "https://wos-sim.ratme.org/simulate";

export function setupLink(payload) {
  // The fragment is our proposed import contract. It requires the user's bookmark
  // until the simulator adds native support. Never pretend this is a saved run.
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const code = btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
  return simulatorHome + "#march-v1=" + code;
}

// This function is self-contained so a user can drag a bookmark from the
// Counter Finder. It touches only named form controls. No network or storage.
async function fillWosForm() {
  try {
    if (location.origin !== "https://wos-sim.ratme.org" || location.pathname !== "/simulate" ||
        location.search || !location.hash.startsWith("#march-v1="))
      throw Error("Open a setup link from Counter finder first.");
    const code = location.hash.slice("#march-v1=".length);
    if (!/^[\w-]{1,32768}$/.test(code)) throw Error("Invalid setup link.");
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(
      atob(code.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0))));
    const units = ["infantry", "lancer", "marksman"], roles = ["attacker", "defender"];
    const check = (v, max) => Number.isInteger(v) && 0 <= v && v <= max;
    const hero = n => typeof n === "string" && /^[A-Za-z -]{1,30}$/.test(n);
    const tier = t => /^t(10|11|12)(_fc([1-9]|10))?$/.test(t);
    // At most 19 supported qualities for each of the three classes.
    const validate = s => s.troop_rows.length >= 3 && s.troop_rows.length <= 57 &&
      new Set(s.troop_rows.map(r => r.unit + "_" + r.tier)).size === s.troop_rows.length &&
      s.troop_rows.every((r,i) => (i < 3 ? r.unit === units[i] : units.includes(r.unit)) &&
        tier(r.tier) && check(r.count, 10000000)) &&
      units.every(u => hero(s.heroes[u].name) && s.heroes[u].skills.join() === "5,5,5,0" &&
        check(s.t12_skill_levels[u],24)) &&
      ["inf","lanc","mark"].every(key => s.stats[key].length === 4 &&
        s.stats[key].every(n => Number.isFinite(n) && n >= 0 && n <= 20000)) &&
      s.joiners.length === (data.rally_mode ? 4 : 0) && s.joiners.every(j => hero(j.name) && j.skill_1 === 5);
    if (typeof data.rally_mode !== "boolean" || data.replicates !== 1000 || !roles.every(role => validate(data[role])))
      throw Error("This setup version is unsupported.");
    const field = name => {
      const n = document.getElementsByName(name)[0];
      if (!n || n.disabled) throw Error("Check field " + name);
      return n;
    };
    const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const write = (name, value) => {
      const n = field(name);
      if (n.value === String(value)) return;
      if (n.tagName === "SELECT") {
        if (![...n.options].some(o => o.value === String(value))) throw Error("Unavailable option in " + name);
        n.value = String(value);
        n.dispatchEvent(new Event("change",{bubbles:true}));
      } else {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
        set.call(n, String(value));
        n.dispatchEvent(new Event("input",{bubbles:true}));
        n.dispatchEvent(new Event("change",{bubbles:true}));
      }
    };
    const ensure = (name, expected) => {
      const actual = field(name).value;
      if (actual !== String(expected) && !(typeof expected === "number" && actual !== "" && Number(actual) === expected))
        throw Error("Please review " + name + " manually.");
    };
    const section = async title => {
      for (const role of roles) {
        const panel = document.querySelector('[data-tour="side-panel-' + role + '"]');
        const b = [...panel.querySelectorAll("button[aria-expanded]")].find(b => b.textContent.includes(title));
        if (!b) throw Error("Could not find " + title);
        if (b.getAttribute("aria-expanded") !== "true") b.click();
      }
      await next();
    };
    field("simulate.rallyMode");
    if (document.querySelector('[aria-label="Close simulate page tour"]'))
      throw Error("Close the page tour, then click the bookmark again.");
    if (!confirm("Fill both marches from Counter finder? This replaces the visible setup and turns off hero stat sync. It leaves Simulate for you to click.")) return;
    if (field("simulate.syncHeroStats").checked) field("simulate.syncHeroStats").click();
    if (field("simulate.rallyMode").checked !== data.rally_mode) field("simulate.rallyMode").click();
    await next();
    await section("Troops, tiers");
    if (document.querySelector('select[name$=".unit"]')) throw Error("Start from a fresh simulator tab with no extra troop rows.");
    write("simulate.replicates", 1000);
    const apply = async values => {
      for (const [key, value] of values) write(key, value);
      await next();
      for (const [key, value] of values) ensure(key, value);
    };
    const primary = [], levels = [], stats = [], joiners = [], skills = [];
    for (const role of roles) {
      const s = data[role];
      for (const [i,u] of units.entries()) {
        const t = role + ".troops." + u, h = role + ".heroes." + u;
        const row = s.troop_rows[i];
        primary.push([t+".tier",row.tier],[t+".count",row.count],[h+".name",s.heroes[u].name]);
        if (row.tier.startsWith("t12")) levels.push([t+".t12SkillTotal",s.t12_skill_levels[u]]);
        for (const [k,v] of [5,5,5,0].entries()) levels.push([h+".skill"+(k+1),v]);
        for (const [j,key] of ["attack","defense","lethality","health"].entries())
          stats.push([role+".stats."+u+"."+key,s.stats[["inf","lanc","mark"][i]][j]]);
      }
      s.joiners.forEach((j,i) => {
        joiners.push([role+".joiners."+i+".hero", j.name]);
        skills.push([role+".joiners."+i+".skill", 5]);
      });
    }
    await apply(primary);
    await apply(levels);
    for (const role of roles) {
      for (const row of data[role].troop_rows.slice(3)) {
        document.querySelector('[data-testid="add-troop-row-' + role + '"]').click();
        await next();
        const select = [...document.querySelectorAll('select[name^="'+role+'.troops."][name$=".unit"]')].at(-1);
        await apply([[select.name, row.unit]]);
        const prefix = select.name.slice(0, -4);
        await apply([[prefix+"tier",row.tier],[prefix+"count",row.count]]);
      }
    }
    if (data.rally_mode) {
      await section("Joiners");
      await apply(joiners);
      await apply(skills);
    }
    await section("Stat bonuses");
    await apply(stats);
    await section("Troops, tiers");
    for (const [name,val] of [...primary,...levels]) ensure(name,val);
    ensure("simulate.replicates",1000);
    alert("Both marches filled. Check the setup and click Simulate when ready.");
  } catch (e) {
    alert("Setup not confirmed. " + e.message + " You can use the copyable details in Counter finder.");
  }
}

export function bookmarkLink() {
  return "javascript:" + encodeURIComponent("void (" + fillWosForm.toString() + ")()");
}
