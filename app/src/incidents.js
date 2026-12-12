// Turns detector verdicts into what a person reads: a plain sentence, how sure
// NABDH is, who decides, and a tamper-evident log entry. English kept simple on
// purpose: the audience reads it fast, often in a second or third language.
import { V } from "./detector.js";

export const LOOK = {
  [V.NORMAL]:     { color: "#1F5FBF", word: "In rhythm" },
  [V.GRID_EVENT]: { color: "#5B4BC4", word: "Real grid event" },
  [V.FABRICATED]: { color: "#D7263D", word: "Fake readings" },
  [V.REPLAY]:     { color: "#D7263D", word: "Old readings re-sent" },
  [V.STUCK]:      { color: "#7A8091", word: "Frozen sensor" },
  [V.BIAS]:       { color: "#E2552B", word: "Under-reported energy" },
  [V.DRIFT]:      { color: "#D98E04", word: "Sensor drifting" },
  [V.FAULT]:      { color: "#D98E04", word: "Bad connection" },
};

const pct = x => `${Math.round(Math.max(0, x) * 100)}%`;
const mmss = s => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;

export function describe(v, f, house, feeder) {
  const h = `House ${house + 1}`;
  switch (v) {
    case V.FABRICATED: return f.forged ? {
      title: `${h} is sending forged readings`,
      why: `They copy the grid's public heartbeat, but not this street's own voltage rhythm (match ${pct(f.vCorr)}). A real meter here would have both.`,
      act: "Readings blocked. Security team alerted." } : {
      title: `${h} is sending readings it did not measure`,
      why: `The numbers look normal, but they do not follow the grid's heartbeat (match ${pct(f.fCorr)}). Real meters always follow it.`,
      act: "Readings blocked. Security team alerted." };
    case V.REPLAY: return {
      title: `${h} is re-sending old readings`,
      why: `Its heartbeat is real, but it is the grid's heartbeat from ${mmss(f.lag)} ago (match ${pct(f.lagCorr)}), not from now (${pct(f.fCorr)}).`,
      act: "Readings blocked. Security team alerted." };
    case V.STUCK: return {
      title: `${h}'s sensor is frozen`,
      why: `Its reading has not changed at all for ${pct(f.frozen)} of the last 30 seconds. Real electricity always moves a little.`,
      act: "Readings blocked. Technician ticket opened." };
    case V.BIAS: return {
      title: `${h}'s meter reports less than the home uses`,
      why: `${f.gap.toFixed(1)} kW left the transformer without reaching any meter. It started at the exact second ${h}'s reading dropped by the same amount, while the home's voltage shows its real use did not change. Tampering or a faulty meter: a person checks before anyone is billed or blamed.`,
      act: "Bills on hold. Field inspection requested." };
    case V.DRIFT: return {
      title: `${h}'s voltage sensor is drifting`,
      why: `The meter is real and in rhythm, but it reads ${Math.abs(f.res).toFixed(1)} V ${f.res > 0 ? "more" : "less"} than the laws of physics predict for its place on the street.`,
      act: "Reading corrected. Recalibration scheduled." };
    case V.FAULT: return {
      title: `${h} has a real electrical problem`,
      why: `The data is honest: the voltage there is ${Math.abs(f.res).toFixed(1)} V too low${f.arcing ? " and it sparks" : ""}. This looks like a loose or burnt connection, which can start a fire.`,
      act: "Technician sent to the house." };
    case V.GRID_EVENT: return feeder.fDev > 0.08 ? {
      title: "Real event on the whole grid",
      why: `The grid's heartbeat dropped ${Math.round(feeder.fDev * 1000)} mHz, probably a power plant tripping. All 24 homes felt it at the same second, so the data is real.`,
      act: "Grid operators alerted. Data trusted." } : {
      title: "Real voltage dip on the whole street",
      why: `Every home's voltage fell ${feeder.sagPct.toFixed(0)}% together, in step. When everyone sees the same thing at the same time, it is real.`,
      act: "Grid operators alerted. Data trusted." };
  }
  return { title: `${h} is back in rhythm`, why: "", act: "" };
}

// who decides: the AI may stop trusting data alone; anything that touches a person
// (a bill, an accusation) or sends a crew needs a human
export function route(v, conf) {
  if (v === V.GRID_EVENT || v === V.STUCK) return "ai";
  if (v === V.DRIFT) return conf >= 0.95 ? "ai" : "one-click";
  return "human";
}
export const ROUTE_TEXT = {
  "ai": "Handled by NABDH",
  "one-click": "Needs one click",
  "human": "A person must decide",
};

// tamper-evident chain: every entry carries a fingerprint of the one before it
function fingerprint(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0"));
}
export class Log {
  constructor() { this.entries = []; this.prev = "0".repeat(16); }
  add(rec) {
    const e = { ...rec, prev: this.prev };
    e.hash = fingerprint(JSON.stringify(e));
    this.entries.push(e); this.prev = e.hash;
    return e;
  }
  intact() {
    let prev = "0".repeat(16);
    for (const e of this.entries) {
      const { hash, ...rest } = e;
      if (rest.prev !== prev || fingerprint(JSON.stringify(rest)) !== hash) return false;
      prev = hash;
    }
    return true;
  }
}
