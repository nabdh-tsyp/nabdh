import { Street, N, PV_HOUSES, ATTACKS } from "./sim.js";
import { Detector, V } from "./detector.js";
import { Stage } from "./scene.js";
import { LOOK, describe, route, ROUTE_TEXT, Log } from "./incidents.js";

const SPEED = 4;                 // simulated seconds per real second
const $ = s => document.querySelector(s);
const ICON = {
  fake: '<path d="M4 12h3l2-6 3 12 2-8 2 5h4"/><path d="M3 3l18 18"/>',
  replay: '<path d="M4 4v6h6"/><path d="M5 15a8 8 0 1 0 1.5-8L4 10"/>',
  freeze: '<path d="M3 12h18"/><path d="M12 3v18M6 6l12 12M18 6 6 18"/>',
  steal: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/><path d="M3 21l4-4"/>',
  drift: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  forger: '<path d="M4 12h3l2-6 3 12 2-8 2 5h4"/><circle cx="19" cy="5" r="2"/>',
  loose: '<path d="M12 2v6M8 8h8l-1 6H9z"/><path d="M12 14v3M9 21l3-4 3 4"/>',
  trip: '<path d="M3 20h18M6 20V9l4 3V9l4 3V5h4v15"/><path d="M14 3l2 2"/>',
  sag: '<path d="M3 7h18M3 12c4 0 5 5 9 5s5-5 9-5"/>',
  campaign: '<circle cx="5" cy="12" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 12l10-5M7 12l10 5"/>',
};

// ---------------------------------------------------------------- setup
const stage = new Stage($("#stage"));
const street = new Street();
const det = new Detector();
const log = new Log();
document.querySelectorAll(".brand,.views,.tools,.rail,.alarms,.monitor,.toast").forEach(e => e.classList.add("glass"));
document.querySelectorAll(".atk").forEach(b => {
  const k = b.dataset.atk || b.dataset.grid || b.dataset.city;
  b.querySelector("i").innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k] || ICON.trip}</svg>`;
});

// listen to the street before showing it: history for replay attacks, calibration
for (let k = 0; k < 1100; k++) { det.ingest(street.step()); if (k === 300) det.finishCalibration(); det.evaluate(); }

const ui = {
  selected: 6, armed: null, paused: false, sound: false, lastTouch: 0,
  prevF: new Float64Array(N), prevDf: new Float64Array(N), wob: new Float64Array(N),
  cards: new Map(), recent: new Map(), gridCard: null, simAcc: 0, refDf: 0, cityAttack: new Set(), cityEvent: 0,
};
for (let j = 0; j < N; j++) ui.prevF[j] = street.last.f[j];

// ---------------------------------------------------------------- live loop
function simStep() {
  const fr = street.step();
  det.ingest(fr);
  const changes = det.evaluate();
  for (const c of changes) onChange(c);

  // heartbeats: a ring every time a meter's reported frequency jumps up (data-driven,
  // so honest meters ring together and a fake one rings at its own times)
  const refDf = (fr.tx.f - (ui.prevTx ?? fr.tx.f)) * 1000; ui.prevTx = fr.tx.f;
  const refBeat = refDf > 3.2 && ui.refDf <= 3.2; ui.refDf = refDf;
  for (let j = 0; j < N; j++) {
    const df = (fr.f[j] - ui.prevF[j]) * 1000; ui.prevF[j] = fr.f[j];
    if (df > 3.2 && ui.prevDf[j] <= 3.2) stage.beat(j, df / 8);
    ui.prevDf[j] = df;
    ui.wob[j] = ui.wob[j] * 0.5 + 0.5 * Math.max(-1, Math.min(1, df / 6));
    stage.wobble(j, ui.wob[j]);
    if (fr.truth.rServ[j] > 0.9) stage.spark(j);          // a real spark is visible in the real world
  }
  if (refBeat) { sound(false); cityBeats(); }
  const sel = ui.selected;
  if (sel >= 0 && ui.prevDf[sel] > 3.2 && !refBeat && det.state[sel].v !== V.NORMAL) sound(true);

  let load = 0; for (const p of fr.p) load += p;
  stage.setLoad(load);
  stage.setDim(Math.min(1, fr.truth.vSrc / 233) ** 4);
  stage.setLeak(det.feeder.gap || 0);
  paintHouses();
  updateStatus();
}

function paintHouses() {
  for (let j = 0; j < N; j++) {
    const st = det.state[j];
    const look = LOOK[st.v];
    stage.setHouse(j, look.color, { alarm: st.v !== V.NORMAL && st.v !== V.GRID_EVENT, frozen: st.v === V.STUCK, checking: st.checking });
  }
}

function updateStatus() {
  const bad = det.state.filter(s => s.v !== V.NORMAL && s.v !== V.GRID_EVENT).length;
  const ev = det.state.some(s => s.v === V.GRID_EVENT);
  const el = $("#status");
  el.textContent = ev ? "Real grid event: every home felt it" : bad ? `${bad} of 24 homes need attention` : "All 24 homes follow the grid's heartbeat";
  el.classList.toggle("alert", bad > 0);
}

// ---------------------------------------------------------------- alarm cards
function onChange({ j, from, to }) {
  if (to === V.GRID_EVENT || from === V.GRID_EVENT) return gridCard(to === V.GRID_EVENT);
  const open = ui.cards.get(j);
  if (to === V.NORMAL) {
    if (open) { resolveCard(open, `House ${j + 1} is back in rhythm.`); ui.cards.delete(j); }
    log.add({ t: det.t, house: j + 1, verdict: "NORMAL", note: "back in rhythm" }); refreshLog();
    return;
  }
  const st = det.state[j], d = describe(to, st.info, j, det.feeder);
  const upgraded = open && open.verdict === V.FABRICATED && to === V.REPLAY;
  let rec = open || ui.recent.get(j);
  if (!rec || !rec.el.isConnected) {
    const card = document.createElement("article"); card.className = "card";
    rec = { el: card, house: j, verdict: to };
  }
  rec.el.classList.remove("resolved");
  $("#cards").prepend(rec.el);
  ui.cards.set(j, rec); ui.recent.set(j, rec);
  fillCard(rec, to, st, d, upgraded);
  if (performance.now() - ui.lastTouch > 6000) { select(j); stage.flyTo(j); }
  trimCards();
}

function fillCard(rec, v, st, d, upgraded) {
  rec.verdict = v;
  const r = route(v, st.conf), c = LOOK[v].color;
  rec.el.style.setProperty("--c", c);
  rec.el.innerHTML = `
    <h3>${d.title}</h3>
    <p class="why">${d.why}</p>
    <div class="meta">
      <div class="sure">How sure: ${Math.round(st.conf * 100)}%<div class="bar"><span style="width:${Math.round(st.conf * 100)}%"></span></div></div>
      <span class="who-chip ${r === "human" ? "human" : "ai"}">${ROUTE_TEXT[r]}</span>
    </div>
    ${r === "human" ? `<p class="act">Until then: data quarantined, no bill, no accusation.</p>
      <div class="decide"><button class="yes">${CONFIRM[v]}</button><button class="no">Reject</button></div>`
      : `<p class="act">${d.act}</p>`}
    ${upgraded ? '<p class="act">Updated: NABDH found the moment these readings were really recorded.</p>' : ""}`;
  rec.el.onclick = e => { if (!e.target.closest("button")) { select(rec.house); stage.flyTo(rec.house); ui.lastTouch = performance.now(); } };
  const yes = rec.el.querySelector(".yes"), no = rec.el.querySelector(".no");
  if (yes) yes.onclick = () => decide(rec, true);
  if (no) no.onclick = () => decide(rec, false);
  log.add({ t: det.t, house: rec.house + 1, verdict: v, sure: +st.conf.toFixed(2), route: r, why: d.why });
  refreshLog();
}

const CONFIRM = { [V.FABRICATED]: "Open a security case", [V.REPLAY]: "Open a security case", [V.BIAS]: "Send an inspector",
  [V.FAULT]: "Send a technician", [V.DRIFT]: "Apply the correction" };
function decide(rec, yes) {
  const box = rec.el.querySelector(".decide");
  box.outerHTML = `<p class="decided" style="color:${yes ? "var(--ok)" : "var(--muted)"}">${yes ? `Done: ${CONFIRM[rec.verdict].toLowerCase()}. Logged.` : "Rejected by the operator. Kept for review."}</p>`;
  log.add({ t: det.t, house: rec.house + 1, verdict: rec.verdict, operator: yes ? "confirmed" : "rejected" });
  refreshLog();
}

function resolveCard(rec, text) {
  rec.el.classList.add("resolved");
  rec.el.querySelector(".decide")?.remove();
  const p = document.createElement("p"); p.className = "act"; p.textContent = text; rec.el.append(p);
}

function gridCard(on) {
  if (on && !ui.gridCard) {
    const el = document.createElement("article"); el.className = "card"; el.style.setProperty("--c", LOOK[V.GRID_EVENT].color);
    $("#cards").prepend(el); ui.gridCard = el;
    const d = describe(V.GRID_EVENT, {}, 0, det.feeder);
    const conf = Math.max(...det.state.map(s => (s.v === V.GRID_EVENT ? s.conf : 0)));
    el.innerHTML = `<h3>${d.title}</h3><p class="why">${d.why}</p>
      <div class="meta"><div class="sure">How sure: ${Math.round(conf * 100)}%<div class="bar"><span style="width:${Math.round(conf * 100)}%"></span></div></div>
      <span class="who-chip ai">${ROUTE_TEXT.ai}</span></div><p class="act">${d.act}</p>
      ${ui.cityEvent ? '<p class="act">Confirmed by 5 of 5 cities at the same second.</p>' : ""}`;
    log.add({ t: det.t, house: "all", verdict: "GRID_EVENT", why: d.why }); refreshLog();
    stage.overview(); trimCards();
  }
  if (!on && ui.gridCard && !det.state.some(s => s.v === V.GRID_EVENT)) {
    ui.gridCard.classList.add("resolved"); ui.gridCard = null;
  }
}
function trimCards() { const all = [...$("#cards").children]; all.slice(8).forEach(e => e.remove()); $("#calm").hidden = all.length > 0; }

// ---------------------------------------------------------------- decision log
function refreshLog() {
  $("#log-count").textContent = `${log.entries.length} decisions, each sealed to the one before`;
  const ok = log.intact();
  const s = $("#log-state");
  s.textContent = ok ? "Every entry is sealed" : `Entry ${ui.tampered + 1} was changed. The seal is broken.`;
  s.className = ok ? "intact" : "broken";
}
$("#btn-tamper").onclick = () => {
  const b = $("#btn-tamper");
  if (ui.tampered === undefined) {
    if (log.entries.length < 2) return toast("Make NABDH decide something first, then try to change it.");
    ui.tampered = Math.max(0, log.entries.length - 3);
    ui.backup = log.entries[ui.tampered].verdict;
    log.entries[ui.tampered].verdict = "NORMAL";        // someone tries to erase an alarm
    b.textContent = "Undo the edit";
    toast(`Someone changed old entry ${ui.tampered + 1} to "nothing happened". The log notices at once.`);
  } else {
    log.entries[ui.tampered].verdict = ui.backup; ui.tampered = undefined; b.textContent = "Try to edit an old entry";
  }
  refreshLog();
};

// ---------------------------------------------------------------- heartbeat monitor
function select(j) { ui.selected = j; }
const ecg = $("#ecg"), g = ecg.getContext("2d");
function drawMonitor() {
  const j = ui.selected, st = det.state[j], look = LOOK[st.v];
  const mon = $(".monitor"); mon.style.setProperty("--c", look.color);
  $("#mon-name").textContent = `House ${j + 1}`;
  $("#mon-state").textContent = st.checking ? "NABDH is checking this house…" : look.word;
  $("#mon-short").textContent = `House ${j + 1}`;
  const fr = street.last;
  $("#mon-vals").textContent = `${fr.v[j].toFixed(1)} V   ${fr.p[j].toFixed(2)} kW${PV_HOUSES.includes(j) ? "   solar roof" : ""}`;
  const f = det.features[j];
  $("#mon-match").textContent = f ? `${Math.round(Math.max(0, f.fCorr) * 100)}%` : "—";
  $("#mon-volt").textContent = f ? `${Math.round(Math.max(0, f.vCorr) * 100)}%` : "—";

  const dpr = Math.min(devicePixelRatio, 2), w = ecg.clientWidth, h = ecg.clientHeight;
  if (ecg.width !== Math.round(w * dpr)) { ecg.width = Math.round(w * dpr); ecg.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.strokeStyle = "rgba(160,175,255,.07)"; g.lineWidth = 1;
  for (let x = 0; x < w; x += 22) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = 0; y < h; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  const n = 44, tr = det.trace(j, n), dx = w / (n - 2), off = (ui.simAcc % 1) * dx;
  const line = (arr, color, width, glow) => {
    g.beginPath();
    for (let k = 0; k < arr.length; k++) {
      const x = k * dx - off, y = h / 2 - Math.max(-1.2, Math.min(1.2, arr[k] / 10)) * h * 0.4;
      if (!k) g.moveTo(x, y); else { const px = (k - 1) * dx - off, py = h / 2 - Math.max(-1.2, Math.min(1.2, arr[k - 1] / 10)) * h * 0.4; g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); }
    }
    g.strokeStyle = color; g.lineWidth = width; g.shadowColor = color; g.shadowBlur = glow; g.stroke(); g.shadowBlur = 0;
  };
  line(tr.ref, "rgba(207,227,255,.75)", 1.6, 0);
  line(tr.meter, look.color, 2.4, 12);
}

// ---------------------------------------------------------------- attacks
const say = {
  fake: "invented numbers", replay: "its own old readings", freeze: "a frozen sensor", steal: "a hidden 70% of its consumption",
  drift: "a drifting voltage sensor", forger: "forged numbers that copy the public heartbeat", loose: "a loose, sparking connection",
};
document.querySelectorAll(".atk[data-atk]").forEach(b => b.onclick = () => arm(b.dataset.atk === ui.armed ? null : b.dataset.atk));
function arm(type) {
  ui.armed = type;
  document.querySelectorAll(".atk").forEach(b => b.classList.toggle("armed", b.dataset.atk === type));
  $("#stage").classList.toggle("picking", !!type);
  const bn = $("#banner");
  bn.hidden = !type; bn.className = "banner";
  if (type) bn.textContent = `${ATTACKS[type].label}: now click a house. Press Esc to cancel.`;
}
addEventListener("keydown", e => { if (e.key === "Escape") arm(null); });

let downAt = null;
$("#stage").addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; ui.lastTouch = performance.now(); stage.controls.autoRotate = false; });
$("#stage").addEventListener("pointermove", e => { stage.setHover(stage.pick(e.clientX, e.clientY)); });
$("#stage").addEventListener("pointerup", e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const j = stage.pick(e.clientX, e.clientY); if (j < 0) return;
  if (ui.armed) {
    if (ui.armed === "steal" && PV_HOUSES.includes(j))
      return toast(`House ${j + 1} has solar panels, so it takes almost nothing from the grid right now. Pick a house without panels.`);
    street.startAttack(j, ui.armed);
    toast(`You gave House ${j + 1} ${say[ui.armed]}. NABDH has not been told. Watch the panel on the right.`);
    select(j); stage.flyTo(j); arm(null);
  } else { select(j); stage.flyTo(j); }
});
document.querySelectorAll(".atk[data-grid]").forEach(b => b.onclick = () => {
  if (b.dataset.grid === "trip") { street.tripPlant(); stage.shockwave(); toast("A power plant tripped somewhere on the grid. Every home will feel it at the same second."); }
  else { street.sag(); toast("The voltage dips on the whole street for 20 seconds."); }
  stage.overview();
});
$("#heal").onclick = () => { street.healAll(); toast("Every attack and fault removed. Watch the homes come back into rhythm."); };

// ---------------------------------------------------------------- five cities
const CITY_FX = { trip: 0 };
function cityBeats() {
  stage.cities.forEach((c, i) => { if (!ui.cityAttack.has(i)) stage.cityBeat(i); });
}
setInterval(() => { for (const i of ui.cityAttack) if (Math.random() < 0.5) stage.cityBeat(i); }, 330);
function paintCities() {
  const worst = det.state.some(s => [V.FABRICATED, V.REPLAY, V.BIAS].includes(s.v)) ? "#FF4D5E"
    : det.state.some(s => s.v !== V.NORMAL && s.v !== V.GRID_EVENT) ? "#FFB547" : null;
  stage.cities.forEach((c, i) => {
    let col = "#4BE38A";
    if (c.name === "Sfax" && worst) col = worst;
    if (ui.cityAttack.has(i)) col = "#FF4D5E";
    if (performance.now() < ui.cityEvent) col = "#9A9BFF";
    stage.setCity(i, col);
  });
}
document.querySelectorAll(".atk[data-city]").forEach(b => b.onclick = () => {
  if (b.dataset.city === "trip") {
    street.tripPlant(); stage.shockwave(); ui.cityEvent = performance.now() + 9000;
    toast("A power plant tripped on the shared grid. Watch all five cities.");
    setTimeout(() => cityCard("#9A9BFF", "Real grid event, confirmed by 5 of 5 cities",
      "All five cities felt the same heartbeat drop at the same second. One city alone could be a local problem; all five together means it is real.",
      "Handled by NABDH", "Grid operators alerted in every city."), 2200);
  } else {
    [0, 2, 4].forEach(i => ui.cityAttack.add(i));
    toast("Someone replays old readings in Bizerte, Sousse and Gabès.");
    setTimeout(() => cityCard("#FF4D5E", "One attacker, three cities",
      "Bizerte, Sousse and Gabès each found meters re-sending readings from 12 minutes ago. They shared only the attack pattern, never household data, and saw it was the same one.",
      "A person must decide", "One security incident opened for the whole network, instead of three separate ones."), 2600);
  }
});
$("#heal-cities").onclick = () => { ui.cityAttack.clear(); ui.cityEvent = 0; street.healAll(); toast("All five cities are back in rhythm."); };
function cityCard(color, title, why, who, act) {
  const el = document.createElement("article"); el.className = "card"; el.style.setProperty("--c", color);
  el.innerHTML = `<h3>${title}</h3><p class="why">${why}</p><div class="meta"><span class="who-chip ${who.startsWith("A person") ? "human" : "ai"}">${who}</span></div><p class="act">${act}</p>`;
  $("#cards").prepend(el); trimCards();
  log.add({ t: det.t, house: "network", verdict: title }); refreshLog();
}

function setView(v) {
  stage.setView(v);
  $("#view-street").classList.toggle("on", v === "street"); $("#view-street").setAttribute("aria-pressed", v === "street");
  $("#view-tunisia").classList.toggle("on", v !== "street"); $("#view-tunisia").setAttribute("aria-pressed", v !== "street");
  $("#rail-street").hidden = v !== "street"; $("#rail-tunisia").hidden = v === "street";
  arm(null);
}
$("#view-street").onclick = () => setView("street");
$("#view-tunisia").onclick = () => setView("tunisia");

// ---------------------------------------------------------------- labels over the 3D scene
const labelBox = $("#labels"), tags = new Map();
function tag(key, text, pos, color, cls = "") {
  let el = tags.get(key);
  if (!el) { el = document.createElement("div"); el.className = `tag ${cls}`; labelBox.append(el); tags.set(key, el); }
  const p = stage.project(pos);
  el.textContent = text; el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.style.setProperty("--c", color);
  el.style.opacity = p.visible ? 1 : 0; el.dataset.seen = "1";
}
function drawLabels() {
  for (const el of tags.values()) el.dataset.seen = "";
  if (stage.view === "street") {
    for (let j = 0; j < N; j++) {
      const st = det.state[j], h = stage.houses[j];
      const show = j === ui.selected || h.hover || (st.v !== V.NORMAL && st.v !== V.GRID_EVENT) || st.checking;
      const full = j === ui.selected;
      if (show) tag(`h${j}`, st.checking ? `House ${j + 1}: checking…` : st.v === V.NORMAL || !full ? `House ${j + 1}` : `House ${j + 1}: ${LOOK[st.v].word}`,
        h.label, st.checking ? "#FFB547" : LOOK[st.v].color);
    }
    tag("tx", det.feeder.gap > 0.2 ? `Transformer: ${det.feeder.gap.toFixed(1)} kW missing` : "Transformer", stage.txLabel, det.feeder.gap > 0.2 ? "#FF8A4D" : "#7FE7FF");
  } else {
    stage.cities.forEach(c => tag(`c${c.name}`, c.name === "Sfax" ? "Sfax (live street)" : c.name, c.label, `#${c.color.getHexString()}`, "city"));
  }
  for (const el of tags.values()) if (!el.dataset.seen) el.style.opacity = 0;
}

// ---------------------------------------------------------------- toast, sound, pause
let toastTimer;
function toast(text) {
  const t = $("#toast"); t.hidden = false; t.textContent = text;
  t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 5200);
}
let audio;
function sound(offBeat) {
  if (!ui.sound) return;
  audio ||= new AudioContext();
  const o = audio.createOscillator(), gn = audio.createGain(), t = audio.currentTime;
  o.frequency.setValueAtTime(offBeat ? 220 : 62, t); o.frequency.exponentialRampToValueAtTime(offBeat ? 160 : 42, t + 0.18);
  gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(offBeat ? 0.18 : 0.5, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(gn).connect(audio.destination); o.start(t); o.stop(t + 0.3);
}
$("#btn-sound").onclick = e => { ui.sound = !ui.sound; e.target.textContent = ui.sound ? "Sound on" : "Sound off"; e.target.setAttribute("aria-pressed", ui.sound); };
$("#btn-pause").onclick = e => { ui.paused = !ui.paused; e.target.textContent = ui.paused ? "Resume" : "Pause"; e.target.setAttribute("aria-pressed", ui.paused); };

// ---------------------------------------------------------------- story mode
const STORY = [
  { t: "This is one street in Sfax", b: "24 homes and one transformer. Each home has a smart meter that reports its electricity every second.", cam: "overview" },
  { t: "Computers act on these readings", b: "They send the bills, plan the grid and react to problems. If a reading is wrong, the computer does the wrong thing, and nobody notices.", cam: "overview" },
  { t: "Readings can be wrong for many reasons", b: "A broken sensor, a person stealing electricity, a hacker sending fake numbers, or a real problem on the grid. The first three must be stopped. The last one must be trusted.", cam: "house" },
  { t: "The grid has a heartbeat", b: "The grid frequency is never exactly 50 Hz. It moves up and down a tiny bit every second, the same for every home at the same moment. The rings on the ground show it: honest homes beat together.", cam: "house" },
  { t: "Fake data has no heartbeat", b: "A real meter records this heartbeat just by measuring. Invented or replayed numbers cannot follow it. The monitor below compares each home with the grid: the two lines should move together.", cam: "house" },
  { t: "NABDH listens, explains, and asks", b: "When a home goes out of rhythm, or its numbers break the laws of physics, NABDH raises an alarm, says why in plain words, and decides if a person must check before anyone is accused.", cam: "overview" },
  { t: "Your turn", b: "Pick an attack on the left, then click a house. NABDH is not told what you did. Then try tripping a power plant: every home moves together, and NABDH trusts it.", cam: "overview" },
];
let step = 0;
function story(k) {
  step = k; const s = STORY[k];
  $("#story").hidden = false;
  $("#story-step").textContent = `Step ${k + 1} of ${STORY.length}`;
  $("#story-title").textContent = s.t; $("#story-body").textContent = s.b;
  $("#story-back").hidden = k === 0;
  $("#story-next").textContent = k === STORY.length - 1 ? "Start" : "Next";
  if (s.cam === "house") { select(6); stage.flyTo(6); } else stage.overview();
}
$("#story-next").onclick = () => (step < STORY.length - 1 ? story(step + 1) : ($("#story").hidden = true));
$("#story-back").onclick = () => story(Math.max(0, step - 1));
$("#story-skip").onclick = () => ($("#story").hidden = true);
$("#btn-story").onclick = () => { setView("street"); story(0); };

// ---------------------------------------------------------------- go
let last = performance.now();
// automatic quality: watch real frame times for a few seconds and step down if the
// PC struggles. Gaps over 250 ms are a hidden or throttled tab, not a slow PC: ignored.
const perf = { t0: performance.now(), samples: [], checks: 0 };
function autoQuality(ms) {
  if (perf.checks > 3 || ms > 250) return;
  perf.samples.push(ms);
  if (performance.now() - perf.t0 < 1500 || perf.samples.length < 20) return;
  const avg = perf.samples.reduce((a, b) => a + b, 0) / perf.samples.length;
  perf.samples = []; perf.t0 = performance.now(); perf.checks++;
  if (avg > 30 && stage.quality > 0) { stage.setQuality(stage.quality - 1); perf.checks = 0; }
}
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); autoQuality(now - last); last = now;
  if (!ui.paused) { ui.simAcc += dt * SPEED; while (ui.simAcc >= 1) { ui.simAcc -= 1; simStep(); } }
  paintCities();
  stage.frame();
  drawMonitor();
  drawLabels();
  requestAnimationFrame(loop);
}
paintHouses(); updateStatus(); refreshLog(); trimCards();
requestAnimationFrame(loop);
window.__nabdh = { stage, det, street, simStep, drawMonitor, drawLabels };
setTimeout(() => { $("#veil").classList.add("gone"); story(0); }, 600);
