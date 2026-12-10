// Every attack on every house: first verdict, final verdict, time to verdict.
import { Street, N, PV_HOUSES, reseed } from "../src/sim.js";
import { Detector, V } from "../src/detector.js";
const expect = { fake: V.FABRICATED, replay: V.REPLAY, freeze: V.STUCK, steal: V.BIAS,
                 drift: V.DRIFT, forger: V.FABRICATED, loose: V.FAULT };
const s0 = new Street(), d0 = new Detector();
const summary = {}; let fa = 0;
for (const [type, want] of Object.entries(expect)) {
  const r = summary[type] = { firstOk: 0, finalOk: 0, missed: 0, times: [], wrong: [] };
  for (let house = 0; house < N; house++) {
    if (type === 'steal' && PV_HOUSES.includes(house)) continue;   // the app blocks this
    reseed(1000 + house); const s = new Street(), d = new Detector();
    for (let k = 0; k < 1100; k++) { d.ingest(s.step()); if (k === 300) d.finishCalibration(); d.evaluate(); }
    s.startAttack(house, type);
    let first = null;
    for (let k = 0; k < 160; k++) {
      d.ingest(s.step());
      for (const c of d.evaluate()) {
        if (c.j === house && c.to !== V.NORMAL && !first) first = { v: c.to, t: k };
        if (c.j !== house && c.to !== V.NORMAL) { fa++; console.log('FA', type, 'attacked', house, 'flagged', c.j, c.to, k); }
      }
    }
    if (!first) { r.missed++; r.wrong.push(`${house}:none`); continue; }
    if (first.v === want) r.firstOk++; else r.wrong.push(`${house}:${first.v}`);
    if (d.state[house].v === want) r.finalOk++;
    r.times.push(first.t);
  }
  r.medianSimS = r.times.sort((a, b) => a - b)[r.times.length >> 1];
  delete r.times;
}
console.table(summary);
console.log("false alarms on other houses:", fa);
