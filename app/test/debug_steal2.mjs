import { Street, reseed, N } from "../src/sim.js";
import { Detector } from "../src/detector.js";
const j = 3; reseed(1000 + j);
const s = new Street(), d = new Detector();
for (let k = 0; k < 1100; k++) { d.ingest(s.step()); if (k === 300) d.finishCalibration(); d.evaluate(); }
const med = a => { const x = Float64Array.from(a).sort(); const m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
s.startAttack(j, "steal"); const tA = s.t + 1;
for (let k = 0; k < 14; k++) {
  d.ingest(s.step()); d.evaluate();
  const t = d.t - 8, h = 6;
  const before = med(d.win(d.gap, -1, h, t - 1)), after = med(d.win(d.gap, -1, h, t + h - 1));
  const ratios = [];
  for (let q = 0; q < N; q++) { const dP = med(d.win(d.m.p, q, h, t + h - 1)) - med(d.win(d.m.p, q, h, t - 1)); ratios.push((-dP / (after - before)).toFixed(2)); }
  console.log("t-tA", t - tA, "d", (after - before).toFixed(2), "after", after.toFixed(2), "r3", ratios[3], "untrusted", [...d.untrusted].join(""), "suspect3", d.suspect[3]);
}
