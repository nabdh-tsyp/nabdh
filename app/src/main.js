// NABDH Live, cinema layout: the street fills the screen, words appear only when
// something happens (a caption, and a label pinned to the house that needs it).
import { Street, N, PV_HOUSES, ATTACKS } from "./sim.js";
import { Detector, V } from "./detector.js";
import { Stage } from "./scene.js";
import { LOOK, describe, route, Log } from "./incidents.js";
import { CaseFile } from "./case.js";
import { TunisiaMap, CITIES } from "./map.js";

const SPEED = 4;                       // simulated seconds per real second
const $ = s => document.querySelector(s);
const SCREEN = {                        // trace colours on the dark monitor screen
  [V.NORMAL]: "#39d98a", [V.GRID_EVENT]: "#a59bff", [V.FABRICATED]: "#ff5a6e", [V.REPLAY]: "#ff5a6e",
  [V.STUCK]: "#9aa3b5", [V.BIAS]: "#ff8a5c", [V.DRIFT]: "#ffbf3d", [V.FAULT]: "#ffbf3d",
};
const CONFIRM = { [V.FABRICATED]: "Open a security case", [V.REPLAY]: "Open a security case",
  [V.BIAS]: "Send an inspector", [V.FAULT]: "Send a technician", [V.DRIFT]: "Apply the correction" };
const NEXT = { [V.FABRICATED]: "Meter isolated, security team told", [V.REPLAY]: "Meter isolated, security team told",
  [V.BIAS]: "Inspection booked, no bill sent yet", [V.FAULT]: "Technician dispatched, home kept safe", [V.DRIFT]: "Sensor recalibrated remotely" };
const WHO = { ai: "NABDH handles it", "one-click": "One click to approve", human: "A person decides" };

// ------------------------------------------------------------------ setup
const stage = new Stage($("#stage"));
const street = new Street();
const det = new Detector();
const log = new Log();
const tmap = new TunisiaMap(document.querySelector("#maphost"), { caption: (t, c) => caption(t, c), onCity: i => cityInfo(i) });
const caseFile = new CaseFile(document.querySelector("#case"), det, street, SPEED);
for (let k = 0; k < 1100; k++) { det.ingest(street.step()); if (k === 300) det.finishCalibration(); det.evaluate(); }

const ui = {
  selected: 6, armed: null, paused: false, sound: false, lastTouch: 0, simAcc: 0, refDf: 0,
  prevF: Float64Array.from(street.last.f), prevDf: new Float64Array(N), wob: new Float64Array(N),
  inc: new Map(), grid: null, focus: null, cityAttack: new Set(), cityEvent: 0, cityNote: null,
};

// ------------------------------------------------------------------ live loop
function simStep() {
  const fr = street.step();
  det.ingest(fr);
  for (const c of det.evaluate()) onChange(c);
  // a heartbeat ring each time a meter's reported frequency jumps up: honest meters
  // ring together, a fake one rings at its own moments, a frozen one never rings
  const refDf = (fr.tx.f - (ui.prevTx ?? fr.tx.f)) * 1000; ui.prevTx = fr.tx.f;
  const refBeat = refDf > 3.2 && ui.refDf <= 3.2; ui.refDf = refDf;
  for (let j = 0; j < N; j++) {
    const df = (fr.f[j] - ui.prevF[j]) * 1000; ui.prevF[j] = fr.f[j];
    if (df > 3.2 && ui.prevDf[j] <= 3.2) stage.beat(j, df / 8);
    ui.prevDf[j] = df;
    ui.wob[j] = ui.wob[j] * 0.5 + 0.5 * Math.max(-1, Math.min(1, df / 6));
    stage.wobble(j, ui.wob[j]);
    if (fr.truth.rServ[j] > 0.9) stage.spark(j);
  }
  if (refBeat) { thump(false); for (let i = 0; i < 5; i++) if (!ui.cityAttack.has(i)) tmap.beat(i); }
  const sel = ui.selected;
  if (ui.prevDf[sel] > 3.2 && !refBeat && det.state[sel].v !== V.NORMAL) thump(true);
  let load = 0; for (const p of fr.p) load += p;
  stage.setLoad(load);
  stage.setLeak(det.feeder.gap || 0);
  for (let j = 0; j < N; j++) {
    const st = det.state[j];
    stage.setHouse(j, LOOK[st.v].color, { alarm: st.v !== V.NORMAL && st.v !== V.GRID_EVENT, frozen: st.v === V.STUCK, checking: st.checking, verdict: st.v });
  }
  status();
}

function status() {
  const bad = det.state.filter(s => s.v !== V.NORMAL && s.v !== V.GRID_EVENT).length;
  const ev = det.state.some(s => s.v === V.GRID_EVENT);
  const el = $("#status");
  el.textContent = ev ? "Real event on the grid: every home felt it at once"
    : bad ? `${bad} of 24 homes need attention` : "All 24 homes beat in step with the grid";
  el.className = ev ? "event" : bad ? "alert" : "";
}

// ------------------------------------------------------------------ verdict changes
function onChange({ j, from, to }) {
  if (to === V.GRID_EVENT || from === V.GRID_EVENT) return gridEvent(to === V.GRID_EVENT);
  if (to === V.NORMAL) {
    const inc = ui.inc.get(j);
    if (inc) { ui.inc.delete(j); seal({ house: j + 1, verdict: "NORMAL", note: "back in step" }); }
    if (ui.focus?.type === "house" && ui.focus.j === j) { caption(`House ${j + 1} is back in step with the grid.`, LOOK[V.NORMAL].color); setFocus(null); }
    return;
  }
  const st = det.state[j];
  const d = describe(to, st.info, j, det.feeder);
  const upgraded = ui.inc.get(j)?.verdict === V.FABRICATED && to === V.REPLAY;
  ui.inc.set(j, { house: j, verdict: to, conf: st.conf, d, route: route(to, st.conf), decided: null, upgraded });
  seal({ house: j + 1, verdict: to, sure: +st.conf.toFixed(2), route: route(to, st.conf) });
  ui.selected = j;
  stage.stamp(j);
  if (caseFile.active && caseFile.c.j === j) {
    const inc = ui.inc.get(j), human = inc.route === "human";
    caseFile.verdict(j, to, st.conf, d, {
      who: WHO[inc.route],
      html: human ? `<p class="then">Until a person decides, the readings are set aside. No bill, no accusation.</p>
        <div class="decide"><button class="yes">${CONFIRM[to]}<small>${NEXT[to]}</small></button><button class="no">Not convinced<small>Kept aside, second review</small></button></div>` : `<p class="then">${d.act}</p>`,
      bind: box => {
        const done = yes => { decide(inc, yes); caseFile.decided(inc.receipt, yes ? CONFIRM[to] : "Not convinced"); box.querySelector(".decide")?.remove(); };
        box.querySelector(".yes")?.addEventListener("click", () => done(true));
        box.querySelector(".no")?.addEventListener("click", () => done(false));
      },
    });
  } else { caption(d.title + ".", LOOK[to].color); setFocus({ type: "house", j }); }
  if (performance.now() - ui.lastTouch > 5000) stage.flyTo(j);
}

function gridEvent(on) {
  if (on && !ui.grid) {
    const conf = Math.max(...det.state.map(s => (s.v === V.GRID_EVENT ? s.conf : 0)));
    ui.grid = { d: describe(V.GRID_EVENT, {}, 0, det.feeder), conf };
    seal({ house: "all", verdict: "GRID_EVENT", sure: +conf.toFixed(2), route: "ai" });
    if (caseFile.active && caseFile.c.def.grid)
      caseFile.verdict(-1, V.GRID_EVENT, conf, ui.grid.d, { who: WHO.ai, html: `<p class="then">${ui.grid.d.act}</p>` });
    else { caption("Real event on the whole grid. NABDH trusts the data.", LOOK[V.GRID_EVENT].color); setFocus({ type: "grid" }); }
    stage.overview();
  }
  if (!on && ui.grid && !det.state.some(s => s.v === V.GRID_EVENT)) {
    ui.grid = null;
    if (ui.focus?.type === "grid") setFocus(null);
  }
}

// ------------------------------------------------------------------ caption
let capTimer;
function caption(text, color) {
  const c = $("#caption");
  c.textContent = text; c.style.setProperty("--c", color); c.classList.add("on");
  clearTimeout(capTimer); capTimer = setTimeout(() => c.classList.remove("on"), 6000);
}

// ------------------------------------------------------------------ the pinned label
function setFocus(f) { ui.focus = f; renderNote(); }
function renderNote() {
  const note = $("#note"), f = ui.focus;
  if (!f) { note.hidden = true; return; }
  note.hidden = false;
  if (f.type === "grid" && ui.grid) {
    const gr = ui.grid, col = LOOK[V.GRID_EVENT].color;
    note.style.setProperty("--c", col);
    note.innerHTML = `<p class="house">The whole street</p><h3>${gr.d.title}</h3><p class="why">${gr.d.why}</p>
      <div class="facts"><p><b>${Math.round(gr.conf * 100)}%</b>how sure</p><p><b>${WHO.ai}</b>who decides</p></div>
      <p class="then">${gr.d.act}${ui.cityEvent > performance.now() ? " Confirmed by 5 of 5 cities at the same second." : ""}</p>`;
    return;
  }
  if (f.type === "city" && ui.cityNote) {
    const c = ui.cityNote; note.style.setProperty("--c", c.color);
    note.innerHTML = `<p class="house">${c.where}</p><h3>${c.title}</h3><p class="why">${c.why}</p>
      <div class="facts">${c.facts ? c.facts.map(([b, t]) => `<p><b>${b}</b>${t}</p>`).join("") : `<p class="${c.human ? "human" : ""}"><b>${c.human ? WHO.human : WHO.ai}</b>who decides</p>`}</div><p class="then">${c.act}</p>`;
    return;
  }
  const inc = ui.inc.get(f.j);
  if (!inc) { note.hidden = true; return; }
  const col = LOOK[inc.verdict].color, human = inc.route === "human";
  note.style.setProperty("--c", col);
  note.innerHTML = `<p class="house">House ${inc.house + 1}</p><h3>${inc.d.title.replace(`House ${inc.house + 1}'s`, "Its").replace(`House ${inc.house + 1}`, "This home")}</h3>
    <p class="why">${inc.d.why}</p>
    <div class="facts"><p><b>${Math.round(inc.conf * 100)}%</b>how sure</p><p class="${human ? "human" : ""}"><b>${WHO[inc.route]}</b>who decides</p></div>
    ${inc.upgraded ? '<p class="then">Updated: NABDH found when these readings were really recorded.</p>' : ""}
    ${human ? (inc.decided ? `<p class="done">${inc.decided}</p>` : `<p class="then">Until then the readings are set aside. No bill, no accusation.</p>
      <div class="decide"><button class="yes">${CONFIRM[inc.verdict]}</button><button class="no">Not convinced</button></div>`)
      : `<p class="then">${inc.d.act}</p>`}`;
  note.querySelector(".yes")?.addEventListener("click", () => decide(inc, true));
  note.querySelector(".no")?.addEventListener("click", () => decide(inc, false));
}
function decide(inc, yes) {
  seal({ house: inc.house + 1, verdict: inc.verdict, operator: yes ? "confirmed" : "not convinced" });
  const e = log.entries[log.entries.length - 1];
  inc.receipt = { n: log.entries.length, hash: e.hash.slice(0, 12), yes };
  inc.decided = yes ? `Done: ${CONFIRM[inc.verdict].toLowerCase()}. Sealed in the log.` : "Set aside for a second look. Sealed in the log.";
  renderNote();
}
function anchorOf(f) {
  if (!f) return null;
  if (f.type === "house") return stage.houses[f.j].label;
  if (f.type === "grid") return stage.view === "street" ? stage.txLabel : { screen: tmap.pos(1) };
  if (f.type === "city") return { screen: tmap.pos(ui.cityNote?.anchor ?? 3) };
}
function placeNote() {
  const note = $("#note"), line = $("#leader-line"), dot = $("#leader-dot");
  const a = anchorOf(ui.focus);
  if (note.hidden || !a) { line.setAttribute("opacity", 0); dot.setAttribute("opacity", 0); return; }
  const p = a.screen ? { ...a.screen, visible: true } : stage.project(a), W = innerWidth, H = innerHeight, w = note.offsetWidth, h = note.offsetHeight;
  const right = a.screen ? true : p.x + 70 + w < W - 24;
  // on the map the note sits in the free space on the right, away from the city labels
  const x = a.screen ? W - w - 28 : right ? p.x + 70 : p.x - 70 - w;
  const y = a.screen ? Math.max(170, Math.min(H - h - 110, p.y - h * 0.3)) : Math.max(215, Math.min(H - h - 100, p.y - h * 0.35));
  note.style.left = `${x}px`; note.style.top = `${y}px`;
  const ex = right ? x : x + w, ey = Math.max(y + 16, Math.min(y + h - 16, p.y));
  for (const [k, v] of Object.entries({ x1: p.x, y1: p.y, x2: ex, y2: ey })) line.setAttribute(k, v);
  dot.setAttribute("cx", p.x); dot.setAttribute("cy", p.y);
  line.setAttribute("opacity", p.visible ? 1 : 0); dot.setAttribute("opacity", p.visible ? 1 : 0);
}

// ------------------------------------------------------------------ pins above houses
const pins = new Map();
function drawPins() {
  for (const el of pins.values()) el.dataset.seen = "";
  const pin = (key, text, pos, color, cls, onClick) => {
    let el = pins.get(key);
    if (!el) { el = document.createElement("button"); $("#pins").append(el); pins.set(key, el); }
    el.onclick = onClick;
    const p = stage.project(pos);
    el.className = `pin ${cls}`; el.textContent = text; el.style.setProperty("--c", color);
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.style.display = p.visible ? "" : "none"; el.dataset.seen = "1";
  };
  if (stage.view === "street") {
    for (let j = 0; j < N; j++) {
      const st = det.state[j], focused = ui.focus?.type === "house" && ui.focus.j === j;
      const alarm = st.v !== V.NORMAL && st.v !== V.GRID_EVENT;
      if (focused) continue;
      if (j === ui.attacked && (st.v === V.NORMAL || st.v === V.GRID_EVENT)) { pin(`h${j}`, st.checking ? `House ${j + 1}: attacked, NABDH checking…` : `House ${j + 1}: attacked by you`, stage.houses[j].label, "#1b1f2a", st.checking ? "checking attacked" : "attacked", () => {}); continue; }
      if (alarm || st.checking) pin(`h${j}`, st.checking ? `House ${j + 1}: checking` : `House ${j + 1}`, stage.houses[j].label,
        st.checking ? "#c57f00" : LOOK[st.v].color, st.checking ? "checking" : "", () => { ui.selected = j; setFocus({ type: "house", j }); stage.flyTo(j); });
      else if (j === ui.selected || stage.houses[j].hover) pin(`h${j}`, `House ${j + 1}`, stage.houses[j].label, LOOK[V.NORMAL].color, "quiet", () => {});
    }
    if (det.feeder.gap > 0.2) pin("tx", `Transformer: ${det.feeder.gap.toFixed(1)} kW unaccounted for`, stage.txLabel, "#e2552b", "", () => {});
  } else {
  }
  for (const el of pins.values()) if (!el.dataset.seen) el.style.display = "none";
}

// ------------------------------------------------------------------ heartbeat monitor
const ecg = $("#ecg"), g = ecg.getContext("2d");
function drawMonitor() {
  const j = ui.selected, st = det.state[j], f = det.features[j];
  document.querySelector(".monitor").style.setProperty("--c", st.v === V.NORMAL ? "#1f5fbf" : LOOK[st.v].color);
  $("#mon-name").textContent = `House ${j + 1}`;
  $("#mon-match").textContent = f ? `${Math.round(Math.max(0, f.fCorr) * 100)}%` : "—";
  const dpr = Math.min(devicePixelRatio, 2), w = ecg.clientWidth, h = ecg.clientHeight;
  if (ecg.width !== Math.round(w * dpr)) { ecg.width = Math.round(w * dpr); ecg.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.strokeStyle = "rgba(57,217,138,.08)"; g.lineWidth = 1;
  for (let x = 0; x < w; x += 15) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = 0; y < h; y += 15) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  const n = 36, tr = det.trace(j, n), dx = w / (n - 2), off = (ui.simAcc % 1) * dx;
  const Y = v => h / 2 - Math.max(-1.25, Math.min(1.25, v / 10)) * h * 0.38;
  const line = (arr, color, width) => {
    g.beginPath();
    for (let k = 0; k < arr.length; k++) {
      const x = k * dx - off, y = Y(arr[k]);
      if (!k) g.moveTo(x, y); else { const px = (k - 1) * dx - off, py = Y(arr[k - 1]); g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); }
    }
    g.strokeStyle = color; g.lineWidth = width; g.stroke();
  };
  line(tr.ref, "rgba(220,228,240,.55)", 1.4);
  const mc = st.checking ? "#ffbf3d" : SCREEN[st.v];
  line(tr.meter, mc, 2.2);
  g.fillStyle = "rgba(220,228,240,.6)"; g.font = "600 10px Bricolage, sans-serif";
  g.fillText("grid", 8, 14); g.fillStyle = mc; g.fillText(`house ${j + 1}`, 36, 14);
}

// ------------------------------------------------------------------ decision log
function seal(rec) { log.add({ t: det.t, ...rec }); refreshLog(); }
function refreshLog() {
  $("#log-count").textContent = log.entries.length;
  const ok = log.intact(), s = $("#log-state");
  s.textContent = ok ? "Seal intact: nothing has been changed" : `Entry ${ui.tampered + 1} was changed. The seal is broken.`;
  s.className = ok ? "intact" : "broken";
  $("#log-list").innerHTML = log.entries.slice(-7).reverse().map(e =>
    `<li><span>${e.house === "all" ? "Whole street" : e.house === "network" ? "Five cities" : `House ${e.house}`}: ${(LOOK[e.verdict]?.word || e.verdict).toLowerCase()}${e.operator ? ` (${e.operator})` : ""}</span><code>${e.hash.slice(0, 8)}</code></li>`).join("");
}
$("#log-open").onclick = () => { const p = $("#log-panel"); p.hidden = !p.hidden; $("#log-open").setAttribute("aria-expanded", !p.hidden); };
$("#btn-tamper").onclick = () => {
  const b = $("#btn-tamper");
  if (ui.tampered === undefined) {
    if (log.entries.length < 2) return caption("Let NABDH decide something first.", "#1b1f2a");
    ui.tampered = Math.max(0, log.entries.length - 3);
    ui.backup = log.entries[ui.tampered].verdict;
    log.entries[ui.tampered].verdict = "NORMAL";
    b.textContent = "Undo the change";
    caption("Someone rewrote an old decision. The seal breaks at once.", "#d7263d");
  } else { log.entries[ui.tampered].verdict = ui.backup; ui.tampered = undefined; b.textContent = "Try to change an old entry"; }
  refreshLog();
};

// ------------------------------------------------------------------ attacks
const SAID = { fake: "invented numbers", replay: "its own old readings", freeze: "a frozen sensor", steal: "a meter that hides 70% of its use",
  drift: "a drifting voltage sensor", forger: "forged numbers that copy the public heartbeat", loose: "a loose, sparking wire" };
document.querySelectorAll(".atk[data-atk]").forEach(b => b.onclick = () => arm(b.dataset.atk === ui.armed ? null : b.dataset.atk));
function arm(type) {
  ui.armed = type;
  document.querySelectorAll(".atk").forEach(b => b.classList.toggle("armed", b.dataset.atk === type));
  $("#stage").classList.toggle("picking", !!type);
  if (type) caption(`${ATTACKS[type].label}: now click a house.`, type === "loose" ? "#c57f00" : "#d7263d");
}
addEventListener("keydown", e => { if (e.key === "Escape") { arm(null); setFocus(null); } });
let downAt = null;
$("#stage").addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; ui.lastTouch = performance.now(); stage.controls.autoRotate = false; });
$("#stage").addEventListener("pointermove", e => stage.setHover(stage.pick(e.clientX, e.clientY)));
$("#stage").addEventListener("pointerup", e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const j = stage.pick(e.clientX, e.clientY);
  if (j < 0) return;
  if (ui.armed) {
    if (ui.armed === "steal" && PV_HOUSES.includes(j))
      return caption(`House ${j + 1} has solar panels and uses almost nothing from the grid. Pick a house without panels.`, "#c57f00");
    street.startAttack(j, ui.armed);
    caseFile.start(ui.armed, j); ui.attacked = j; setFocus(null);
    caption(`You gave House ${j + 1} ${SAID[ui.armed]}. NABDH was not told.`, "#1b1f2a");
    ui.selected = j; stage.flyTo(j); arm(null);
  } else { ui.selected = j; stage.flyTo(j); setFocus(ui.inc.has(j) ? { type: "house", j } : null); }
});
document.querySelectorAll(".atk[data-grid]").forEach(b => b.onclick = () => {
  if (b.dataset.grid === "trip") { street.tripPlant(); stage.shockwave(); caption("A power plant just tripped somewhere on the grid.", "#5b4bc4"); }
  else { street.sag(); caption("The voltage dips on the whole street.", "#5b4bc4"); }
  caseFile.start(b.dataset.grid, -1); setFocus(null);
  stage.overview();
});
$("#heal").onclick = () => { street.healAll(); caseFile.close(); ui.attacked = null; caption("All attacks removed. Watch every home fall back in step.", "#1f5fbf"); };

// ------------------------------------------------------------------ five cities
ui.sigs = 0; setInterval(() => { if (!ui.paused && stage.view !== "street") ui.sigs += 5; }, 1000);
setInterval(() => { for (const i of ui.cityAttack) if (Math.random() < 0.5) tmap.beat(i); }, 330);   // attacked nodes beat out of step
function paintCities() {
  const worst = det.state.some(s => [V.FABRICATED, V.REPLAY, V.BIAS].includes(s.v)) ? "#d7263d"
    : det.state.some(s => s.v !== V.NORMAL && s.v !== V.GRID_EVENT) ? "#c57f00" : null;
  const bad = det.state.filter(s => s.v !== V.NORMAL && s.v !== V.GRID_EVENT).length;
  let inStep = 0;
  for (let i = 0; i < 5; i++) {
    let col = "#1f5fbf", text = i === 3 ? "live street, in step" : "in step";
    if (i === 3 && worst) { col = worst; text = `live street, ${bad} home${bad > 1 ? "s" : ""} need attention`; }
    if (ui.cityAttack.has(i)) { col = "#d7263d"; text = "replayed readings found"; }
    if (performance.now() < ui.cityEvent) { col = "#5b4bc4"; text = "felt the dip"; }
    tmap.setCity(i, col, text); if (col === "#1f5fbf" || col === "#5b4bc4") inStep++;   // a real event is felt in step
  }
  $("#net-step").textContent = `${inStep} of 5`;
  $("#net-sig").textContent = ui.sigs.toLocaleString("en");
}
document.querySelectorAll(".atk[data-city]").forEach(b => b.onclick = () => {
  if (b.dataset.city === "trip") {
    street.tripPlant(); tmap.wave(); ui.cityEvent = performance.now() + 9000;
    caption("A power plant tripped on the shared grid. Watch all five cities.", "#5b4bc4");
    setTimeout(() => cityNote({ where: "All five cities", anchor: 1, color: "#5b4bc4", human: false,
      title: "Real event, confirmed by 5 of 5 cities",
      why: "Every city felt the same heartbeat drop at the same second. One city alone could be a local problem. All five together means it is real.",
      act: "Grid operators alerted in every city." }), 2200);
  } else {
    [0, 2, 4].forEach(i => ui.cityAttack.add(i)); setTimeout(() => tmap.campaign([0, 2, 4]), 2600);
    caption("Someone replays old readings in Bizerte, Sousse and Gabès.", "#d7263d");
    setTimeout(() => cityNote({ where: "Bizerte, Sousse, Gabès", anchor: 2, color: "#d7263d", human: true,
      title: "One attacker, three cities",
      why: "Each city found meters re-sending readings from 12 minutes ago. They shared only the attack pattern, never what a family consumes, and saw it was the same one.",
      act: "One security case for the whole network, instead of three separate ones." }), 2600);
  }
});
$("#heal-cities").onclick = () => { ui.cityAttack.clear(); tmap.campaign([]); ui.cityEvent = 0; street.healAll(); setFocus(null); caption("All five cities are back in step.", "#1f5fbf"); };
// clicking a node opens its card: what it watches and what it shares
function cityInfo(i) {
  const c = CITIES[i], bad = ui.cityAttack.has(i);
  ui.cityNote = { where: c.gov + " governorate", anchor: i, color: bad ? "#d7263d" : "#1f5fbf", human: false, info: true,
    title: c.live ? "Sfax: the live street you are attacking" : `${c.name} node`,
    why: c.live ? "The 24 homes you see in the street view. Every attack you run there shows up here."
      : `Watches ${c.meters.toLocaleString("en")} meters on ${c.feeders} feeders. ${bad ? "Right now it finds meters re-sending old readings." : "Every meter follows the grid's heartbeat."}`,
    act: "Shares with the network: the heartbeat, alarms and attack patterns. Never household readings.",
    facts: [[c.meters.toLocaleString("en"), "meters watched"], [c.feeders, c.feeders > 1 ? "feeders" : "feeder"], ["0", "household readings shared"]] };
  setFocus({ type: "city" });
}
function cityNote(c) { ui.cityNote = c; seal({ house: "network", verdict: c.title }); caption(c.title + ".", c.color); setFocus({ type: "city" }); }
$("#view-switch").onclick = () => {
  const toCities = stage.view === "street";
  stage.setView(toCities ? "tunisia" : "street");
  $("#maphost").hidden = !toCities; $("#stage").style.visibility = toCities ? "hidden" : "";
  document.body.classList.toggle("cities", toCities);
  if (toCities) tmap.play(); else tmap.skip();
  $("#view-switch").textContent = toCities ? "Back to the street" : "See five cities";
  $("#dock-street").hidden = toCities; $("#dock-cities").hidden = !toCities;
  arm(null); setFocus(null);
};

// ------------------------------------------------------------------ sound, pause
let audio;
function thump(offBeat) {
  if (!ui.sound) return;
  audio ||= new AudioContext();
  const o = audio.createOscillator(), gn = audio.createGain(), t = audio.currentTime;
  o.frequency.setValueAtTime(offBeat ? 220 : 62, t); o.frequency.exponentialRampToValueAtTime(offBeat ? 160 : 42, t + 0.18);
  gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(offBeat ? 0.18 : 0.5, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(gn).connect(audio.destination); o.start(t); o.stop(t + 0.3);
}
$("#btn-sound").onclick = e => { ui.sound = !ui.sound; e.target.textContent = ui.sound ? "Sound on" : "Sound off"; e.target.setAttribute("aria-pressed", ui.sound); };
$("#btn-pause").onclick = e => { ui.paused = !ui.paused; e.target.textContent = ui.paused ? "Resume" : "Pause"; e.target.setAttribute("aria-pressed", ui.paused); };

// ------------------------------------------------------------------ story: film subtitles
const STORY = [
  { t: "This is one street in Sfax", b: "24 homes and one transformer. Every home has a smart meter that reports its electricity every second.", cam: "wide" },
  { t: "Computers act on those readings", b: "They send the bills, plan the grid and react to problems. If a reading is wrong, the computer does the wrong thing, and nobody notices.", cam: "wide" },
  { t: "Readings can be wrong for many reasons", b: "A broken sensor. A person stealing electricity. A hacker sending fake numbers. Or a real problem on the grid. The first three must be caught. The last one must be trusted.", cam: "house" },
  { t: "The grid has a heartbeat", b: "Grid frequency is never exactly 50 Hz. It moves a tiny bit every second, the same for every home at the same moment. The thin rings on the ground show it: honest homes beat together.", cam: "house" },
  { t: "Fake data has no heartbeat", b: "A real meter records this heartbeat just by measuring. Invented numbers cannot follow it. Replayed numbers follow an old heartbeat, not today's. The small screen at the bottom left compares one home with the grid. The two lines should move together.", cam: "house" },
  { t: "NABDH listens, explains, and asks", b: "When a home falls out of step, or its numbers break the laws of physics, NABDH says so in one sentence, shows how sure it is, and lets a person decide before anyone is accused.", cam: "wide" },
  { t: "Your turn", b: "Pick an attack at the bottom of the screen, then click a house. NABDH is not told what you did. Then trip a power plant: every home moves together, and NABDH trusts it.", cam: "wide" },
];
let step = 0;
function story(k) {
  step = k; const s = STORY[k];
  $("#story").hidden = false; document.body.classList.add("telling");
  $("#story-step").textContent = `${k + 1} of ${STORY.length}`;
  $("#story-title").textContent = s.t; $("#story-body").textContent = s.b;
  $("#story-back").hidden = k === 0;
  $("#story-next").textContent = k === STORY.length - 1 ? "Start" : "Next";
  if (s.cam === "house") { ui.selected = 6; stage.flyTo(6); } else stage.overview();
}
const endStory = () => { $("#story").hidden = true; document.body.classList.remove("telling"); };
$("#story-next").onclick = () => (step < STORY.length - 1 ? story(step + 1) : endStory());
$("#story-back").onclick = () => story(Math.max(0, step - 1));
$("#story-skip").onclick = endStory;
$("#btn-story").onclick = () => { if (stage.view !== "street") $("#view-switch").click(); setFocus(null); story(0); };

// ------------------------------------------------------------------ automatic quality
// watch real frame times and step down on a slow PC; gaps over 250 ms are a hidden tab
const perf = { t0: performance.now(), samples: [], checks: 0 };
function autoQuality(ms) {
  if (stage.hq || perf.checks > 3 || ms > 250) return;
  perf.samples.push(ms);
  if (performance.now() - perf.t0 < 1500 || perf.samples.length < 20) return;
  const avg = perf.samples.reduce((a, b) => a + b, 0) / perf.samples.length;
  perf.samples = []; perf.t0 = performance.now(); perf.checks++;
  if (avg > 40 && stage.quality > 1) { stage.setQuality(stage.quality - 1); perf.checks = 0; }
}

// ------------------------------------------------------------------ go
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); autoQuality(now - last); last = now;
  if (!ui.paused) { ui.simAcc += dt * SPEED; while (ui.simAcc >= 1) { ui.simAcc -= 1; simStep(); } }
  paintCities();
  if (stage.view === "street") stage.frame(); else tmap.frame();   // only one view renders at a time
  drawMonitor(); drawPins(); placeNote(); caseFile.draw();
  requestAnimationFrame(loop);
}
status(); refreshLog();
requestAnimationFrame(loop);
window.__nabdh = { stage, det, street, simStep };
stage.intro();
setTimeout(() => $("#veil").classList.add("gone"), 300);
setTimeout(() => story(0), 4300);
// after 25 s without anyone touching it, the camera drifts slowly around the model again
setInterval(() => { if (performance.now() - ui.lastTouch > 25000 && !stage.tween) stage.controls.autoRotate = true; }, 2000);
