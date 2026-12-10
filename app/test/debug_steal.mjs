import { Street, reseed } from "../src/sim.js";
import { Detector } from "../src/detector.js";
const j0 = +process.argv[2] || 0; reseed(1000 + j0); const s = new Street(), d = new Detector();
for (let k = 0; k < 1100; k++) { d.ingest(s.step()); if (k === 300) d.finishCalibration(); d.evaluate(); }
const j = +process.argv[2] || 0;
console.log("house", j, "reported p before", s.last.p[j].toFixed(2), "true P", s.last.truth.P[j].toFixed(2));
s.startAttack(j, "steal");
for (let k = 0; k < 40; k++) {
  d.ingest(s.step()); d.evaluate();
  const g = d.gap[d.t % 2400];
  if (k % 2 === 0 || k < 12) console.log(k, "gap", g.toFixed(2), "suspect", d.suspect[j], "state", d.state[j].v, "cand", d.state[j].cand);
}
