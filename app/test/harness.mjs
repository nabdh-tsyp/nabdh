// Headless check of the live detector: every attack on several houses.
import { Street, N } from "../src/sim.js";
import { Detector, V } from "../src/detector.js";

function boot() {
  const s = new Street(), d = new Detector();
  for (let k = 0; k < 1200; k++) { d.ingest(s.step()); if (k === 300) d.finishCalibration(); d.evaluate(); }
  return { s, d };
}
const expect = { fake: V.FABRICATED, replay: V.REPLAY, freeze: V.STUCK, steal: V.BIAS,
                 drift: V.DRIFT, forger: V.FABRICATED, loose: V.FAULT };
const rows = [];
let falseAlarms = 0, calmChecks = 0;
for (const type of [...Object.keys(expect), "trip", "sag", "none"]) {
  for (const house of [2, 9, 15, 21]) {
    const { s, d } = boot();
    if (type === "trip") s.tripPlant(); else if (type === "sag") s.sag(); else if (type !== "none") s.startAttack(house, type);
    let first = null, verdicts = {}, final = null;
    for (let k = 0; k < 150; k++) {
      d.ingest(s.step());
      for (const c of d.evaluate()) {
        const target = type === "trip" || type === "sag" ? true : c.j === house;
        if (target && c.to !== V.NORMAL) { verdicts[c.to] = (verdicts[c.to] || 0) + 1; if (!first) first = { v: c.to, t: k }; }
        if (!target && c.to !== V.NORMAL && c.to !== V.GRID_EVENT) falseAlarms++;
      }
      if (k % 2 === 0) calmChecks += N;
      if (type !== 'trip' && type !== 'sag' && type !== 'none') final = d.state[house].v;
    }
    rows.push({ type, house, first: first ? `${first.v} @${first.t}s` : "-", final, lag: type === 'replay' ? `${d.state[house].info.lag} vs ${s.attack[house]?.lag}` : '', ok: type in expect ? first?.v === expect[type] : (type === "none" ? !first : first?.v === V.GRID_EVENT) });
  }
}
console.table(rows);
console.log("false alarms on innocent houses:", falseAlarms, "out of", calmChecks, "checks");
