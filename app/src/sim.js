// Live 1-second simulation of one Tunisian low-voltage street, ported from
// nabdh/simulator.py and nabdh/injectors.py. Physics creates genuine events and
// faults; attacks only change what a meter REPORTS. The detector never sees this
// file's internals, only the reported frames.

export const N = 24;            // houses on the street
// homes with rooftop solar: their net consumption is near zero, so there is little to steal
export const PV_HOUSES = [1, 4, 6, 9, 13, 16, 19, 22];
const R_SEG = 0.005, R_SERV = 0.04, R_TX = 0.004, V_SRC = 233;
const HIST = 2400;              // seconds of honest history kept (for replay attacks)

// small seeded RNG so the street looks the same every time the demo opens
let seed = 20261213;
export const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const reseed = x => { seed = x; };
const gauss = () => { let s = 0; for (let k = 0; k < 6; k++) s += rand(); return s - 3; };

export const ATTACKS = {
  fake:   { label: "Fake the data",     kind: "data" },
  replay: { label: "Replay old data",   kind: "data" },
  freeze: { label: "Freeze the sensor", kind: "data" },
  steal:  { label: "Steal power",       kind: "data" },
  drift:  { label: "Drift the sensor",  kind: "data" },
  forger: { label: "Smart forger",      kind: "data" },
  loose:  { label: "Loose connection",  kind: "physical" },
};

export class Street {
  constructor() {
    this.t = 0;
    this.f = 50; this.vSrc = V_SRC; this.cloud = 0.9;
    this.house = Array.from({ length: N }, (_, j) => ({
      base: 0.45 + 0.6 * rand(),
      acKw: rand() < 0.8 ? 1.1 + 0.9 * rand() : 0,
      acOn: rand() < 0.5, acLeft: 60 + 400 * rand(),
      fridgeOn: rand() < 0.4, fridgeLeft: 300 * rand(),
      burst: 0, burstKw: 0,
      pv: PV_HOUSES.includes(j) ? 2.4 + 0.5 * rand() : 0,
      wobble: 0,
    }));
    this.attack = new Array(N).fill(null);   // { type, t0, ... } per house
    this.events = [];                          // grid-wide events in progress
    // honest measured history, used only by the replay attacker
    this.hist = { v: new Float32Array(HIST * N), i: new Float32Array(HIST * N),
                  p: new Float32Array(HIST * N), f: new Float32Array(HIST * N) };
    this.last = null;
  }

  // ---------- controls ----------
  startAttack(j, type) {
    const a = { type, t0: this.t };
    const l = this.last;
    if (type === "freeze") Object.assign(a, { v: l.v[j], i: l.i[j], p: l.p[j], f: l.f[j] });
    if (type === "fake" || type === "forger")
      Object.assign(a, { v: l.v[j], p: Math.max(0.6, l.p[j]), f: 50 + 0.02 * gauss() });
    if (type === "replay") a.lag = 300 + Math.floor(rand() * 600);   // 5 to 15 minutes back
    if (type === "steal") a.k = 0.3;     // the meter reports only 30% of the real consumption
    this.attack[j] = a;
  }
  heal(j) { this.attack[j] = null; }
  healAll() { this.attack.fill(null); this.events = []; }
  tripPlant() { this.events.push({ type: "trip", t0: this.t, dur: 90 }); }
  sag() { this.events.push({ type: "sag", t0: this.t, dur: 20 }); }

  // ---------- one simulated second ----------
  step() {
    this.t++;
    const t = this.t;
    // grid frequency: random wobble around 50 Hz, the same for the whole grid
    this.f += 0.02 * (50 - this.f) + 0.004 * gauss();
    this.vSrc += 0.01 * (V_SRC - this.vSrc) + 0.15 * gauss();
    this.cloud = Math.min(1, Math.max(0.4, this.cloud + 0.01 * (0.9 - this.cloud) + 0.01 * gauss()));
    let f = this.f, vSrc = this.vSrc;
    for (const e of this.events) {
      const k = t - e.t0;
      if (e.type === "trip" && k >= 0) f += -0.18 * Math.min(k / 4, 1) * Math.exp(-Math.max(k - 4, 0) / 30);
      if (e.type === "sag" && k >= 0 && k < e.dur) vSrc *= 0.9;
    }
    this.events = this.events.filter(e => t - e.t0 < e.dur + 60);

    // household demand (kW); PV makes it negative
    const P = new Float64Array(N), rServ = new Float64Array(N).fill(R_SERV);
    for (let j = 0; j < N; j++) {
      const h = this.house[j];
      if (--h.acLeft <= 0) { h.acOn = !h.acOn; h.acLeft = 30 + (h.acOn ? 420 : 360) * -Math.log(rand() + 1e-9); }
      if (--h.fridgeLeft <= 0) { h.fridgeOn = !h.fridgeOn; h.fridgeLeft = 300 + 900 * rand(); }
      if (h.burst > 0) h.burst--; else if (rand() < 0.6 / 3600) { h.burst = 60 + 240 * rand(); h.burstKw = 1.8 + 0.6 * rand(); }
      h.wobble += 0.05 * (0 - h.wobble) + 0.01 * gauss();
      P[j] = h.base + h.wobble + (h.acOn ? h.acKw : 0) + (h.fridgeOn ? 0.15 : 0) + (h.burst > 0 ? h.burstKw : 0)
             - h.pv * 0.22 * this.cloud;
      const a = this.attack[j];
      if (a && a.type === "loose") rServ[j] = 0.8 * (1 + (rand() < 0.08 ? 0.8 * rand() : 0));
    }

    // radial feeder: voltage drop along the street (Ohm's law)
    let itot = 0; for (let j = 0; j < N; j++) itot += P[j] * 1000 / 230;
    const v0 = vSrc - R_TX * itot;
    let V = new Float64Array(N).fill(v0), I = new Float64Array(N);
    for (let it = 0; it < 3; it++) {
      for (let j = 0; j < N; j++) I[j] = P[j] * 1000 / V[j];
      let down = 0; const Id = new Float64Array(N);
      for (let j = N - 1; j >= 0; j--) { down += I[j]; Id[j] = down; }
      let drop = 0;
      for (let j = 0; j < N; j++) { drop += R_SEG * Id[j]; V[j] = v0 - drop - rServ[j] * I[j]; }
    }
    let loss = 0, down = 0;
    for (let j = N - 1; j >= 0; j--) { down += I[j]; loss += R_SEG * down * down + rServ[j] * I[j] * I[j]; }
    let pSum = 0; for (let j = 0; j < N; j++) pSum += V[j] * I[j] / 1000;

    // what honest meters measure
    const mv = new Float64Array(N), mi = new Float64Array(N), mp = new Float64Array(N), mf = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      mv[j] = V[j] + 0.03 * gauss();
      mi[j] = I[j] * (1 + 0.002 * gauss());
      mp[j] = mv[j] * mi[j] / 1000;
      mf[j] = f + 0.001 * gauss();
    }
    const tx = { v: v0 + 0.03 * gauss(), i: itot * (1 + 0.002 * gauss()),
                 p: (pSum + loss / 1000) * (1 + 0.002 * gauss()), f: f + 0.001 * gauss() };

    // remember honest readings (the replay attacker re-sends these later)
    const slot = (t % HIST) * N;
    this.hist.v.set(mv, slot); this.hist.i.set(mi, slot); this.hist.p.set(mp, slot); this.hist.f.set(mf, slot);

    // what meters REPORT: attacks happen here, after the physics
    const rv = mv.slice(), ri = mi.slice(), rp = mp.slice(), rf = mf.slice();
    for (let j = 0; j < N; j++) {
      const a = this.attack[j]; if (!a) continue;
      const age = t - a.t0;
      if (a.type === "freeze") { rv[j] = a.v; ri[j] = a.i; rp[j] = a.p; rf[j] = a.f; }
      if (a.type === "fake" || a.type === "forger") {
        a.v += 0.01 * (231 - a.v) + 0.15 * gauss();
        a.p = Math.min(6, Math.max(0.2, a.p + 0.01 * (1.2 - a.p) + 0.03 * gauss()));
        a.f += 0.02 * (50 - a.f) + 0.004 * gauss();
        rv[j] = a.v; rp[j] = a.p; ri[j] = a.p * 1000 / a.v;
        // the forger copies the PUBLIC grid frequency; the plain faker invents one
        rf[j] = a.type === "forger" ? tx.f + 0.001 * gauss() : a.f;
      }
      if (a.type === "replay") {
        const s = (((t - a.lag) % HIST) + HIST) % HIST * N + j;
        rv[j] = this.hist.v[s]; ri[j] = this.hist.i[s]; rp[j] = this.hist.p[s]; rf[j] = this.hist.f[s];
      }
      if (a.type === "steal") { ri[j] *= a.k; rp[j] *= a.k; }
      if (a.type === "drift") { const d = Math.min(8, 0.05 * age); rv[j] += d; rp[j] *= rv[j] / mv[j]; }
    }
    this.last = { t, tx, v: rv, i: ri, p: rp, f: rf,
                  truth: { f, vSrc, P, rServ } };   // truth is for the visuals only, never the detector
    return this.last;
  }
}
