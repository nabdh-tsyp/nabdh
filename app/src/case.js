// The investigation panel: every attack is told in four steps, with a live chart of
// the one clue that gives that attack away. Plain words first, numbers second.
import { N } from "./sim.js";
import { V } from "./detector.js";
import { LOOK } from "./incidents.js";

const INK = "#1b1f2a", GRID = "#9aa3b5", BAD = "#d7263d", OK = "#1f5fbf", WARN = "#c57f00", EVENT = "#5b4bc4";

// what each attack is, in one sentence, and the question NABDH asks to catch it
export const CASES = {
  fake: {
    title: "Fake data", expect: [V.FABRICATED],
    did: h => `House ${h}'s meter now sends numbers it invents. They look exactly like real electricity readings.`,
    missed: "A normal detector checks whether 231 V is a normal value. It is, so it sees nothing.",
    question: "Does this meter still follow the grid's heartbeat?",
    chart: "beat", line: 0.45,
  },
  replay: {
    title: "Replay old data", expect: [V.REPLAY],
    did: h => `House ${h}'s meter re-sends its own real readings from several minutes ago, like an old security-camera video played as if it were live.`,
    missed: "Every value is a real reading, so a normal detector finds nothing strange.",
    question: "Its heartbeat is real, but is it the heartbeat of now?",
    chart: "beat", line: 0.45,
  },
  freeze: {
    title: "Frozen sensor", expect: [V.STUCK],
    did: h => `House ${h}'s sensor is stuck. It repeats the same reading every second.`,
    missed: "The repeated value is a normal value, so it passes simple range checks.",
    question: "Does the reading still move a little, as real electricity always does?",
    chart: "flat",
  },
  steal: {
    title: "Stolen power", expect: [V.BIAS],
    did: h => `House ${h}'s meter now reports only 30% of what the home really uses. The rest is stolen.`,
    missed: "Its readings are smaller but normal-looking. Many homes use little power.",
    question: "Does all the energy add up at the transformer?",
    chart: "gap", line: 0.2,
  },
  drift: {
    title: "Drifting sensor", expect: [V.DRIFT],
    did: h => `House ${h}'s voltage sensor slowly reads higher and higher, like a scale that loses its calibration.`,
    missed: "The drift is slow and the values stay in the normal range for a long time.",
    question: "Is the voltage where the laws of physics say it should be?",
    chart: "volt", line: 0.35,
  },
  forger: {
    title: "Smart forger", expect: [V.FABRICATED],
    did: h => `House ${h} sends forged numbers that copy the grid's public heartbeat: a smarter hacker.`,
    missed: "The copied heartbeat would fool a check that looks at the grid's rhythm alone.",
    question: "Does it have both the grid's heartbeat and this street's own voltage rhythm?",
    chart: "two",
  },
  loose: {
    title: "Loose wire", expect: [V.FAULT],
    did: h => `A wire at House ${h} is loose and overheating. The meter is honest: the problem is physical and dangerous.`,
    missed: "A normal detector would call any strange data an attack, and might block an honest meter.",
    question: "Is the data honest? And is the voltage where physics says it should be?",
    chart: "volt", line: 0.35,
  },
  trip: {
    title: "Power plant trip", expect: [V.GRID_EVENT], grid: true,
    did: () => "A power plant somewhere on the grid stops suddenly. This is real, not an attack.",
    missed: "A normal detector sees every home change at once and raises 24 false alarms.",
    question: "Do all the homes feel it at the same second?",
    chart: "all",
  },
  sag: {
    title: "Voltage dip", expect: [V.GRID_EVENT], grid: true,
    did: () => "The voltage drops on the whole street for 20 seconds because of a fault upstream. This is real.",
    missed: "A normal detector sees every home's voltage drop and raises 24 false alarms.",
    question: "Do all the homes feel it at the same second?",
    chart: "allv",
  },
};

export class CaseFile {
  constructor(el, det, street, speed) {
    this.el = el; this.det = det; this.street = street; this.speed = speed;
    this.c = null; this.canvas = null;
  }
  get active() { return !!this.c; }
  start(type, j) {
    const def = CASES[type];
    this.c = { type, j, def, t0: this.det.t, caught: null };
    const who = def.grid ? "The whole street" : `House ${j + 1}`;
    this.el.hidden = false;
    this.el.style.setProperty("--c", def.grid ? EVENT : type === "loose" ? WARN : BAD);
    this.el.innerHTML = `
      <header><p class="kicker">${who}</p><h3>${def.title}</h3><button class="x" aria-label="Close">×</button></header>
      <ol class="timeline" aria-label="Timeline">
        <li class="on" data-k="start"><i></i><b>Attack</b><span>0 s</span></li>
        <li data-k="sus"><i></i><b>Suspicious</b><span>…</span></li>
        <li data-k="verdict"><i></i><b>Verdict</b><span>…</span></li>
        <li data-k="decision"><i></i><b>${def.grid ? "Action" : "Decision"}</b><span>…</span></li>
      </ol>
      <ol class="steps">
        <li><b>What happened</b><p>${def.did(j + 1)}</p></li>
        <li><b>What the readings look like</b><p class="looks"></p><p class="missed">${def.missed}</p></li>
        <li class="now"><b>What NABDH checks</b><p>${def.question}</p><canvas></canvas><p class="metric"></p></li>
        <li class="verdict"><b>Verdict</b><p class="wait">NABDH is checking…</p></li>
      </ol>`;
    this.canvas = this.el.querySelector("canvas");
    this.el.querySelector(".x").onclick = () => this.close();
  }
  close() { this.c = null; this.el.hidden = true; }
  secs() { return Math.max(1, Math.round((this.det.t - this.c.t0) / this.speed)); }
  mark(k, text) {
    const li = this.el.querySelector(`.timeline [data-k="${k}"]`); if (!li || li.classList.contains("on")) return;
    li.classList.add("on"); li.querySelector("span").textContent = text ?? `${this.secs()} s`;
  }
  // the evidence behind a verdict, as checks a person can read in two seconds
  evidence(j, v) {
    const f = this.det.features[j] || {}, pc = x => `${Math.round(Math.max(0, x || 0) * 100)}%`;
    if (this.c.def.grid) {
      const moved = this.det.state.filter(s => s.v === V.GRID_EVENT).length;
      return [[true, `${moved} of 24 homes changed at the same second`], [true, "Every meter still follows the heartbeat"], [true, "Energy still adds up at the transformer"]];
    }
    const rows = [
      [(f.fCorr ?? 1) >= 0.45, `Follows the grid's heartbeat (${pc(f.fCorr)})`],
      [(f.vCorr ?? 1) >= 0.45, `Follows this street's voltage rhythm (${pc(f.vCorr)})`],
      [(f.frozen ?? 0) < 0.5, "Reading still moves like real electricity"],
      [Math.abs(f.res ?? 0) <= 0.35, `Voltage where physics predicts (${(f.res ?? 0) >= 0 ? "+" : ""}${(f.res ?? 0).toFixed(1)} V)`],
      [!(v === V.BIAS), "Energy adds up at the transformer"],
    ];
    if (v === V.REPLAY && f.lag) rows.splice(1, 0, [false, `Its heartbeat is ${Math.floor(f.lag / 60)} min ${f.lag % 60} s old`]);
    return rows;
  }
  decided(receipt, choice) {
    if (!this.c || !receipt) return;
    this.mark("decision");
    const box = this.el.querySelector(".verdict");
    box.querySelector(".then")?.remove();
    box.insertAdjacentHTML("beforeend", `<div class="receipt"><p><b>${choice}</b>Sealed as decision #${receipt.n}</p><code>${receipt.hash}</code></div>`);
  }
  // called when the detector changes its verdict for a house (or the whole street)
  verdict(j, v, conf, describe, actions) {
    const c = this.c;
    // a first "fake" verdict may be refined into "replay" once the original moment is found
    if (!c || (c.caught && !(c.caught.v === V.FABRICATED && v === V.REPLAY))) return;
    const mine = c.def.grid ? v === V.GRID_EVENT : j === c.j && v !== V.NORMAL;
    if (!mine) return;
    const secs = c.caught?.secs ?? this.secs();
    this.mark("sus", `${Math.max(1, secs - 1)} s`); this.mark("verdict", `${secs} s`);
    if (!actions.html.includes("decide")) this.mark("decision", "auto");
    c.caught = { v, conf, secs };
    const right = c.def.expect.includes(v);
    const box = this.el.querySelector(".verdict");
    box.classList.add("done"); box.style.setProperty("--v", LOOK[v].color);
    box.innerHTML = `<b>Verdict</b>
      <p class="stamp">${right ? "Caught" : "Flagged"}: ${LOOK[v].word.toLowerCase()}</p>
      <p>${describe.why}</p>
      <ul class="evidence">${this.evidence(j, v).map(([ok, t]) => `<li class="${ok ? "ok" : "no"}">${t}</li>`).join("")}</ul>
      <div class="conf"><span style="--p:${Math.round(conf * 100)}%"></span><p><b>${Math.round(conf * 100)}% sure</b> · found in ${secs} s · ${actions.who}</p></div>
      ${actions.html}`;
    actions.bind?.(box);
  }
  // live clue chart, every frame
  draw() {
    const c = this.c; if (!c) return;
    const d = this.det, j = c.j, f = d.features[j] || {};
    if (!c.def.grid && d.state[j]?.checking) this.mark("sus");
    const fr = this.street.last;
    if (!c.def.grid) this.el.querySelector(".looks").textContent =
      `${fr.v[j].toFixed(1)} V and ${Math.max(0, fr.p[j]).toFixed(2)} kW: normal-looking numbers.`;
    else this.el.querySelector(".looks").textContent = "Every home's numbers change at once.";
    const cv = this.canvas, dpr = Math.min(devicePixelRatio, 2), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const metric = this.el.querySelector(".metric");
    const line = (arr, color, w, lo, hi, dash) => {
      g.beginPath(); g.setLineDash(dash || []);
      arr.forEach((v, k) => { const x = (k / (arr.length - 1)) * (W - 8) + 4, y = H - 14 - ((v - lo) / (hi - lo || 1)) * (H - 30); k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.strokeStyle = color; g.lineWidth = w; g.stroke(); g.setLineDash([]);
    };
    const label = (text, x, y, color) => { g.fillStyle = color; g.font = "600 11px Bricolage, sans-serif"; g.fillText(text, x, y); };
    const gauge = (y, name, val, thr, goodAbove = true) => {          // a match bar with its pass line
      const pass = goodAbove ? val >= thr : val <= thr;
      g.fillStyle = "#ece6da"; g.fillRect(4, y, W - 8, 12);
      g.fillStyle = pass ? OK : BAD; g.fillRect(4, y, (W - 8) * Math.max(0, Math.min(1, val)), 12);
      g.fillStyle = INK; g.fillRect(4 + (W - 8) * thr, y - 3, 2, 18);
      label(`${name}: ${Math.round(Math.max(0, val) * 100)}%  ${pass ? "✓" : "✗"}`, 4, y - 6, pass ? OK : BAD);
    };
    const spread = arrs => { let lo = Infinity, hi = -Infinity; for (const a of arrs) for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } const m = (hi - lo) * 0.15 + 1e-3; return [lo - m, hi + m]; };

    switch (c.def.chart) {
      case "beat": {
        const ref = d.beat(-1, 40), me = d.beat(j, 40), [lo, hi] = spread([ref, me]);
        line(ref, GRID, 1.6, lo, hi); line(me, BAD, 2.2, lo, hi);
        label("grid heartbeat", 6, 12, GRID); label(`house ${j + 1}`, 100, 12, BAD);
        let txt = `In step with the grid: ${Math.round(Math.max(0, f.fCorr || 0) * 100)}% (real meters: about 90%, alarm below 45%).`;
        if (c.type === "replay" && f.lag) txt += ` Searching the past… it matches the grid of ${Math.floor(f.lag / 60)} min ${f.lag % 60} s ago (${Math.round(f.lagCorr * 100)}%).`;
        metric.textContent = txt; break;
      }
      case "flat": {
        const me = d.series(j, "v", 40), nb = d.series((j + 2) % N, "v", 40), [lo, hi] = spread([me, nb]);
        line(nb, GRID, 1.6, lo, hi); line(me, BAD, 2.4, lo, hi);
        label("a neighbour's voltage", 6, 12, GRID); label(`house ${j + 1}`, 150, 12, BAD);
        metric.textContent = `Seconds with no change at all: ${Math.round((f.frozen || 0) * 30)} of 30. Real electricity never stays perfectly still.`; break;
      }
      case "gap": {
        const gap = d.series(-1, "gap", 60), [lo, hi] = spread([gap, [0, 0.3]]);
        const thrY = H - 14 - ((0.2 - lo) / (hi - lo)) * (H - 30);
        g.strokeStyle = INK; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(4, thrY); g.lineTo(W - 4, thrY); g.stroke(); g.setLineDash([]);
        line(gap, BAD, 2.4, lo, hi); label("power missing at the transformer (kW)", 6, 12, BAD);
        const tx = d.series(-1, "txp", 1)[0], ms = d.metersPower();
        metric.textContent = `The transformer sends ${tx.toFixed(1)} kW. All meters together report ${ms.toFixed(1)} kW. Missing: ${Math.max(0, gap[gap.length - 1]).toFixed(2)} kW, appeared the second House ${j + 1}'s reading dropped.`; break;
      }
      case "volt": {
        const me = d.series(j, "v", 60), tw = d.series(j, "twin", 60), [lo, hi] = spread([me, tw]);
        line(tw, GRID, 1.8, lo, hi, [5, 4]); line(me, c.type === "loose" ? WARN : BAD, 2.4, lo, hi);
        label("what physics predicts", 6, 12, GRID); label(`house ${j + 1} measures`, 140, 12, c.type === "loose" ? WARN : BAD);
        const gapV = f.res ?? (me[me.length - 1] - tw[tw.length - 1]);     // the same 30 s average the verdict uses
        metric.textContent = c.type === "loose"
          ? `Heartbeat ${Math.round(Math.max(0, f.fCorr || 0) * 100)}% in step: the data is honest. But the voltage is ${Math.abs(gapV).toFixed(1)} V below the prediction, with sparks.`
          : `Difference from physics: ${gapV >= 0 ? "+" : ""}${gapV.toFixed(1)} V (alarm beyond 0.35 V). The meter is real and in step, but its sensor has moved.`;
        break;
      }
      case "two": {
        gauge(30, "follows the grid's heartbeat", Math.max(0, f.fCorr || 0), 0.45);
        gauge(80, "follows this street's voltage rhythm", Math.max(0, f.vCorr || 0), 0.45);
        metric.textContent = "The copied heartbeat passes. The local voltage rhythm cannot be copied from outside the street, so it fails."; break;
      }
      case "all": case "allv": {
        const key = c.def.chart === "all" ? "f" : "v", picks = [0, 5, 9, 14, 18, 23];
        const arrs = picks.map(k => d.series(k, key, 50)), [lo, hi] = spread(arrs);
        arrs.forEach((a, i) => line(a, i ? "rgba(91,75,196,.45)" : EVENT, i ? 1.4 : 2.2, lo, hi));
        label(key === "f" ? "grid frequency seen by 6 homes" : "voltage seen by 6 homes", 6, 12, EVENT);
        c.moved = Math.max(c.moved || 0, d.state.filter(s => s.v === V.GRID_EVENT).length);
        const moved = c.moved;
        metric.textContent = `${moved} of 24 homes moved together, at the same second. When everyone sees the same thing, it is real.`; break;
      }
    }
  }
}
