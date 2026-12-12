// NABDH detector, live version. Same method as nabdh/detector.py (pulse checks,
// voltage twin, energy balance, rule ladder) on a 30 s window re-evaluated every
// 2 s, so a judge sees a verdict within seconds. It only sees reported frames.
import { N } from "./sim.js";

const H = 2400, W = 30, EVAL = 2, LOOK = 120;
const R_SEG = 0.005, R_SERV = 0.04;
export const TH = { fCorr: 0.45, vCorr: 0.45, res: 0.35, gap: 0.2, step: 0.25 };

export const V = {   // verdicts, in plain words
  NORMAL: "NORMAL", GRID_EVENT: "GRID_EVENT", STUCK: "STUCK", DRIFT: "DRIFT", BIAS: "BIAS",
  FABRICATED: "FABRICATED", REPLAY: "REPLAY", FAULT: "EQUIPMENT_FAULT",
};

const ring = () => new Float64Array(H);
const ringN = () => new Float64Array(H * N);

function corr(a, b) {
  const n = a.length; let ma = 0, mb = 0;
  for (let k = 0; k < n; k++) { ma += a[k]; mb += b[k]; }
  ma /= n; mb /= n;
  let sab = 0, sa = 0, sb = 0;
  for (let k = 0; k < n; k++) { const x = a[k] - ma, y = b[k] - mb; sab += x * y; sa += x * x; sb += y * y; }
  return sa * sb > 1e-18 ? sab / Math.sqrt(sa * sb) : 0;
}
const sig = x => 1 / (1 + Math.exp(-x));
const median = arr => { const s = Float64Array.from(arr).sort(); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m])) : 0; };

export class Detector {
  constructor() {
    this.t = 0;
    this.tx = { v: ring(), i: ring(), p: ring(), f: ring() };
    this.m = { v: ringN(), i: ringN(), p: ringN(), f: ringN(), twin: ringN(), loc: ringN() };
    this.gap = ring();
    this.offset = new Float64Array(N); this.offN = 0;
    this.untrusted = new Uint8Array(N);
    this.suspect = new Float64Array(N).fill(-1);   // bias suspicion start time, -1 = none
    this.state = Array.from({ length: N }, () => ({ v: V.NORMAL, cand: V.NORMAL, n: 0, conf: 0.99, info: {} }));
    this.feeder = { event: null };
    this.features = [];
    this.calibrating = true;
  }
  at(arr, t, j = -1) { const s = ((t % H) + H) % H; return j < 0 ? arr[s] : arr[s * N + j]; }
  win(arr, j, n = W, end = this.t) { const o = new Float64Array(n); for (let k = 0; k < n; k++) o[k] = this.at(arr, end - n + 1 + k, j); return o; }

  ingest(fr) {
    const t = this.t = fr.t, s = (t % H);
    this.tx.v[s] = fr.tx.v; this.tx.i[s] = fr.tx.i; this.tx.p[s] = fr.tx.p; this.tx.f[s] = fr.tx.f;
    for (let j = 0; j < N; j++) {
      this.m.v[s * N + j] = fr.v[j]; this.m.i[s * N + j] = fr.i[j];
      this.m.p[s * N + j] = fr.p[j]; this.m.f[s * N + j] = fr.f[j];
    }
    // Kirchhoff imputation: a meter already caught lying cannot bend the twin
    const I = Float64Array.from(fr.i);
    let nBad = 0, trusted = 0;
    for (let j = 0; j < N; j++) this.untrusted[j] ? nBad++ : (trusted += I[j]);
    if (nBad) for (let j = 0; j < N; j++) if (this.untrusted[j]) I[j] = (fr.tx.i - trusted) / nBad;
    // voltage twin: what Ohm's law says each meter should read
    let down = 0; const Id = new Float64Array(N);
    for (let j = N - 1; j >= 0; j--) { down += I[j]; Id[j] = down; }
    let drop = 0; const r = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      drop += R_SEG * Id[j];
      const tw = fr.tx.v - drop - R_SERV * I[j];
      this.m.twin[s * N + j] = tw;
      r[j] = fr.v[j] - tw;
    }
    if (this.calibrating) { for (let j = 0; j < N; j++) this.offset[j] += (r[j] - this.offset[j]) / (this.offN + 1); this.offN++; }
    // local residual: compare with neighbours on both sides, skip untrusted ones
    for (let j = 0; j < N; j++) {
      const side = (a, b) => { const x = []; for (let k = a; k <= b; k++) if (k >= 0 && k < N && k !== j && !this.untrusted[k]) x.push(r[k] - this.offset[k]); return x; };
      const own = r[j] - this.offset[j];
      const up = side(j - 2, j - 1), dn = side(j + 1, j + 2);
      let loc;
      if (!up.length || !dn.length) loc = own - median(up.length ? side(j - 3, j - 1) : side(j + 1, j + 3));
      else { const a = own - median(up), b = own - median(dn); loc = Math.sign(a) === Math.sign(b) ? Math.sign(a) * Math.min(Math.abs(a), Math.abs(b)) : 0; }
      this.m.loc[s * N + j] = loc;
    }
    // energy balance at the transformer
    let pSum = 0, loss = 0; down = 0;
    for (let j = N - 1; j >= 0; j--) { down += fr.i[j]; loss += R_SEG * down * down + R_SERV * fr.i[j] ** 2; }
    for (let j = 0; j < N; j++) pSum += fr.p[j];
    this.gap[s] = fr.tx.p - pSum - loss / 1000;
    if (!this.calibrating) this.trackBias();
  }

  // a gap that opens in the same second one meter's reading drops by the same amount
  trackBias() {
    const t = this.t - 8, h = 6;
    const before = median(this.win(this.gap, -1, h, t - 1)), after = median(this.win(this.gap, -1, h, t + h - 1));
    const prevA = median(this.win(this.gap, -1, h, t - 2)), prevB = median(this.win(this.gap, -1, h, t + h - 2));
    const d = after - before;
    if (Math.abs(d) > TH.step && Math.abs(d) >= Math.abs(prevB - prevA)) {
      let best = -1, bestErr = 1e9;
      let liar = false;
      const step = (buf, j) => median(this.win(buf, j, h, t + h - 1)) - median(this.win(buf, j, h, t - 1));
      const dV = Array.from({ length: N }, (_, j) => step(this.m.v, j));
      for (let j = 0; j < N; j++) {
        const dP = step(this.m.p, j);
        const ratio = -dP / d;
        if (this.untrusted[j]) { if (Math.abs(ratio) > 0.3) liar = true; continue; }
        if (Math.abs(ratio - 1) >= 0.4) continue;
        // Ohm's law tie-breaker: a home that really uses less sees its own voltage rise
        // (less current through its service wire). A meter that only reports less does not.
        const nb = (dV[Math.max(0, j - 1)] + dV[Math.min(N - 1, j + 1)]) / 2;
        const expect = R_SERV * Math.max(0.5, -step(this.m.i, j));
        if (d > 0 && (dV[j] - nb) / expect > 0.5) continue;      // the drop was real: honest home
        if (Math.abs(ratio - 1) < bestErr) { bestErr = Math.abs(ratio - 1); best = j; }
      }
      if (!liar && best >= 0 && bestErr < 0.4) {
        if (d > 0 && after > TH.gap) this.suspect[best] = t;
        if (d < 0) this.suspect[best] = -1;
      }
    }
    // a suspicion ends when the missing energy has been gone for 30 s (not during its first 30 s)
    if (median(this.win(this.gap, -1, 30)) < 0.25 * TH.gap)
      for (let j = 0; j < N; j++) if (this.suspect[j] >= 0 && this.t - this.suspect[j] > 40) this.suspect[j] = -1;
  }

  finishCalibration() { this.calibrating = false; }

  // evaluate every meter; returns list of state changes
  evaluate() {
    if (this.calibrating || this.t % EVAL) return [];
    const t = this.t;
    const dref = diff(this.win(this.tx.f, -1, W + 1));
    const fWin = this.win(this.tx.f, -1, W), vtx = this.win(this.tx.v, -1, W);
    const fDev = Math.max(...fWin.map(x => Math.abs(x - 50)));
    const vRef = median(this.win(this.tx.v, -1, 120, t - W));
    const sagPct = 100 * (1 - Math.min(...vtx) / vRef);
    const gapNow = median(this.win(this.gap, -1, W));
    const gridEvent = fDev > 0.08 || sagPct > 5;
    this.feeder = { fDev, sagPct, gap: gapNow, gridEvent, fMin: Math.min(...fWin) };

    const changes = [];
    this.features = [];
    for (let j = 0; j < N; j++) {
      const fm = diff(this.win(this.m.f, j, W + 1));
      const vm = diff(this.win(this.m.v, j, W + 1)), tw = diff(this.win(this.m.twin, j, W + 1));
      const im = diff(this.win(this.m.i, j, W + 1));
      // spikes (sparks) are clipped before comparing rhythms; their presence is kept as a clue
      const fCorr = corr(fm, dref), vCorrRaw = corr(vm, tw), vCorr = corr(clip(vm), clip(tw));
      const arcing = vCorr - vCorrRaw > 0.2;
      let frozen = 0; for (let k = 0; k < vm.length; k++) if (vm[k] === 0 && im[k] === 0) frozen++;
      frozen /= vm.length;
      const loc = this.win(this.m.loc, j); let res = 0, jump = 0;
      for (let k = 0; k < W; k++) { res += loc[k]; if (k) jump = Math.max(jump, Math.abs(loc[k] - loc[k - 1])); }
      res /= W;
      const riCorr = corr(this.win(this.m.loc, j, LOOK), this.win(this.m.i, j, LOOK));
      const f = { fCorr, vCorr, vCorrRaw, arcing, frozen, res, jump, riCorr, gap: gapNow, fDev, sagPct, lag: 0, lagCorr: 0 };
      let [v, conf] = this.ladder(j, f, gridEvent);
      this.features[j] = f;
      // hysteresis: a verdict must repeat to raise; three calm checks to clear
      const st = this.state[j];
      const same = v === st.cand || ([V.FABRICATED, V.REPLAY].includes(v) && [V.FABRICATED, V.REPLAY].includes(st.cand));
      if (same) { st.n++; st.cand = v; } else { st.cand = v; st.n = 1; }
      // a lost pulse must persist for a full window before NABDH names it, so the
      // replay search works on clean evidence; meanwhile the house shows "checking"
      const pulseLost = v === V.FABRICATED || v === V.REPLAY;
      let need = v === V.NORMAL ? 3 : v === V.GRID_EVENT ? 1 : pulseLost ? W / EVAL + 2 : 2;
      // once a problem is named, changing to a different problem needs much stronger evidence
      const upgrade = st.v === V.FABRICATED && v === V.REPLAY;
      // sparks come and go: a house already called faulty (or stealing) is not re-labelled drift
      if (v === V.DRIFT && (st.v === V.FAULT || st.v === V.BIAS)) v = st.v;
      if (st.v !== V.NORMAL && st.v !== V.GRID_EVENT && v !== V.NORMAL && !upgrade) need = Math.max(need, 20);
      st.checking = st.v === V.NORMAL && pulseLost && st.n < need;
      if (st.n >= need && v !== st.v) { changes.push({ j, from: st.v, to: v }); st.v = v; }
      if (v === st.v) { st.conf = conf; st.info = f; }
      this.untrusted[j] = [V.FABRICATED, V.REPLAY, V.STUCK].includes(st.v) ? 1 : 0;
    }
    return changes;
  }

  ladder(j, f, gridEvent) {
    if (f.frozen > 0.5) return [V.STUCK, Math.min(0.99, f.frozen)];
    if (f.fCorr < TH.fCorr || f.vCorr < TH.vCorr) {
      const [lag, lc] = this.findReplay(j);
      f.lag = lag; f.lagCorr = lc;
      if (lc > 0.75 && f.fCorr < TH.fCorr) return [V.REPLAY, Math.min(0.99, lc)];
      f.forged = f.fCorr >= TH.fCorr;   // copies the public pulse, fails the local one
      const strength = f.forged ? f.vCorr : Math.max(f.fCorr, 0);
      return [V.FABRICATED, Math.min(0.99, sig((TH.fCorr - strength) / 0.08))];
    }
    // theft: energy vanished at the transformer at the second this reading dropped
    if (this.suspect[j] >= 0 && f.gap > 0.5 * TH.gap) return [V.BIAS, Math.min(0.99, sig((f.gap - TH.gap) / TH.gap))];
    // while the heartbeat match is already sliding, judge the pulse first, not the voltage level
    if (f.fCorr >= 0.75 && Math.abs(f.res) > TH.res) {
      // a real bad joint pulls the voltage DOWN, with sparks or deeper as the house draws more
      if (f.res < 0 && (f.arcing || f.riCorr < -0.5))
        return [V.FAULT, Math.min(0.99, sig((Math.abs(f.res) - TH.res) / TH.res))];
      // a sensor drifts slowly; a sudden multi-volt jump or a slipping rhythm is something else
      if (f.jump <= 1.0 && f.vCorr >= 0.7)
        return [V.DRIFT, Math.min(0.99, sig((Math.abs(f.res) - TH.res) / (0.5 * TH.res)))];
    }
    if (gridEvent) return [V.GRID_EVENT, Math.min(0.99, 0.5 + 0.5 * Math.max(f.fCorr, 0))];
    return [V.NORMAL, 0.99];
  }

  // search the reference history for the moment this heartbeat was really recorded
  findReplay(j) {
    const x = diff(this.win(this.m.f, j, W + 1));
    let best = 0, lag = 0;
    const maxLag = Math.min(H - W - 5, this.t - W - 2);
    for (let L = 30; L <= maxLag; L++) {
      const c = corr(x, diff(this.win(this.tx.f, -1, W + 1, this.t - L)));
      if (c > best) { best = c; lag = L; }
    }
    return [lag, best];
  }

  // the live heartbeat traces for the monitor strip (frequency change per second, mHz)
  trace(j, n) {
    return { ref: diff(this.win(this.tx.f, -1, n + 1)).map(x => x * 1000),
             meter: diff(this.win(this.m.f, j, n + 1)).map(x => x * 1000) };
  }
  match(j) { const f = this.features[j]; return f ? f : null; }

  // raw series for the investigation panel: what NABDH looks at, second by second
  series(j, key, n) {
    if (key === "gap") return Array.from(this.win(this.gap, -1, n));
    if (key === "twin") return Array.from(this.win(this.m.twin, j, n), x => x + this.offset[j]);
    if (key === "txp") return Array.from(this.win(this.tx.p, -1, n));
    return Array.from(this.win(this.m[key], j, n));
  }
  metersPower() { let s = 0; for (let j = 0; j < N; j++) s += this.at(this.m.p, this.t, j); return s; }
  // the grid's heartbeat and the same for any meter, as changes per second (mHz)
  beat(j, n) { return diff(this.win(j < 0 ? this.tx.f : this.m.f, j, n + 1)).map(x => x * 1000); }
}

function diff(a) { const o = new Float64Array(a.length - 1); for (let k = 1; k < a.length; k++) o[k - 1] = a[k] - a[k - 1]; return o; }

// clip spikes at 3 median-absolute-deviations so a few sparks cannot hide a rhythm
function clip(a) {
  const med = median(a), mad = median(Array.from(a, x => Math.abs(x - med))) || 1e-6;
  return a.map(x => Math.max(med - 3 * mad, Math.min(med + 3 * mad, x)));
}
