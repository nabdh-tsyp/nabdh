// The five-city view: a cinematic descent from the globe to Tunisia, then a working
// network map. One orthographic projection is animated the whole way (rotation and
// scale), so it is a single continuous camera move, not a cut between two pictures.
// Borders: Natural Earth (public domain).
import { geoOrthographic, geoPath, geoGraticule10 } from "d3-geo";
import geo from "../assets/geo/tunisia.json";
import world from "../assets/geo/world.json";

const NS = "http://www.w3.org/2000/svg";
// countries synchronised with the Continental European grid: one shared heartbeat
const SYNC = new Set(["TUN", "DZA", "MAR", "ESP", "PRT", "FRA", "BEL", "NLD", "LUX", "DEU", "CHE", "AUT", "ITA", "SVN",
  "HRV", "BIH", "SRB", "MNE", "MKD", "ALB", "GRC", "BGR", "ROU", "HUN", "SVK", "CZE", "POL", "DNK", "TUR", "UKR", "MDA",
  "LTU", "LVA", "EST", "KOS"]);
export const CITIES = [
  { name: "Bizerte", gov: "Bizerte", lon: 9.87, lat: 37.27, dx: 13, dy: -4, feeders: 3, meters: 612 },
  { name: "Tunis", gov: "Tunis", lon: 10.18, lat: 36.8, dx: 14, dy: 5, feeders: 6, meters: 1480 },
  { name: "Sousse", gov: "Sousse", lon: 10.64, lat: 35.83, dx: 14, dy: 5, feeders: 4, meters: 905 },
  { name: "Sfax", gov: "Sfax", lon: 10.76, lat: 34.74, dx: 14, dy: 5, live: true, feeders: 1, meters: 24 },
  { name: "Gabès", gov: "Gabès", lon: 10.1, lat: 33.88, dx: -14, dy: 5, anchor: "end", feeders: 2, meters: 438 },
];
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4]];
const WEST = { lon: 7.5, lat: 36.0 };
const feature = rings => ({ type: "Feature", geometry: { type: "MultiPolygon", coordinates: rings.map(r => [r]) } });
const ease = k => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = x => Math.max(0, Math.min(1, x));
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e); return e;
};

export class TunisiaMap {
  constructor(host, { caption = () => {}, onCity = () => {} } = {}) {
    this.host = host; this.caption = caption; this.onCity = onCity;
    this.svg = el("svg", { class: "map", role: "img", "aria-label": "Globe zooming to a map of Tunisia with five NABDH nodes" }, host);
    this.svg.addEventListener("click", () => { if (this.intro && !this.intro.done) this.skip(); });
    this.pulses = []; this.waves = []; this.ripples = new Array(5).fill(-9); this.colors = new Array(5).fill("#1f5fbf");
    this.texts = CITIES.map(c => (c.live ? "live street, in step" : "in step"));
    this.k = 1;                       // 0 = globe, 1 = Tunisia: everything is placed from this
    this.layout();
    addEventListener("resize", () => { this.layout(); this.draw(); });
  }

  // ---------------- camera keyframes
  layout() {
    const W = this.W = this.host.clientWidth || innerWidth, H = this.H = this.host.clientHeight || innerHeight;
    this.svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const L = Math.max(360, W * 0.25), R = Math.max(420, W * 0.28);   // room for the legend (left) and the city card (right)
    const box = L + R < W * 0.7 ? [[L, 96], [W - R, H - 104]]        // a narrow window has no room for both: centre Tunisia
      : [[W * 0.12, Math.min(96, H * 0.15)], [W * 0.88, Math.max(H * 0.15 + 40, H - 104)]];
    const fit = geoOrthographic().rotate([-9.8, -34.0]).clipAngle(90).fitExtent(box, feature(geo.tunisia));
    const m = Math.min(W, H);
    this.keys = [
      { lon: -12, lat: 30, scale: m * 0.36, x: W * 0.5, y: H * 0.53 },     // the globe, Atlantic side
      { lon: 6, lat: 39, scale: m * 0.4, x: W * 0.5, y: H * 0.53 },        // Europe and North Africa in view
      { lon: 9.5, lat: 36.5, scale: m * 1.6, x: W * 0.52, y: H * 0.5 },    // the western Mediterranean
      { lon: 9.8, lat: 34.0, scale: fit.scale(), x: fit.translate()[0], y: fit.translate()[1] },   // Tunisia
    ];
    this.build();
  }
  camera(k) {                                  // k: 0..3 across the keyframes
    const i = Math.min(2, Math.floor(k)), t = ease(clamp01(k - i)), a = this.keys[i], b = this.keys[i + 1];
    return { lon: lerp(a.lon, b.lon, t), lat: lerp(a.lat, b.lat, t), scale: Math.exp(lerp(Math.log(a.scale), Math.log(b.scale), t)), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
  }

  // ---------------- scene graph (paths get their shape in draw())
  build() {
    const s = this.svg; s.innerHTML = "";
    const defs = el("defs", {}, s);
    const og = el("radialGradient", { id: "ocean", cx: "38%", cy: "32%", r: "75%" }, defs);
    el("stop", { offset: "0%", "stop-color": "#e8f0f5" }, og); el("stop", { offset: "100%", "stop-color": "#b9cad7" }, og);
    const hg = el("radialGradient", { id: "halo" }, defs);
    el("stop", { offset: "70%", "stop-color": "rgba(140,170,200,.0)" }, hg); el("stop", { offset: "86%", "stop-color": "rgba(140,170,200,.35)" }, hg); el("stop", { offset: "100%", "stop-color": "rgba(140,170,200,0)" }, hg);
    this.bg = el("rect", { x: 0, y: 0, width: this.W, height: this.H, class: "space" }, s);
    this.halo = el("circle", { fill: "url(#halo)" }, s);
    this.sphere = el("path", { class: "sphere", fill: "url(#ocean)" }, s);
    this.grat = el("path", { class: "graticule" }, s);
    this.worldG = el("g", {}, s);
    this.countries = world.map(c => ({ ...c, f: feature(c.rings), p: el("path", { class: SYNC.has(c.a3) ? "w-country sync" : "w-country" }, this.worldG) }));
    this.detail = el("g", { class: "detail" }, s);
    this.nb = Object.values(geo.neighbours).map(r => ({ f: feature(r), p: el("path", { class: "neighbour" }, this.detail) }));
    this.tShadow = el("path", { class: "country-shadow" }, this.detail);
    this.tFill = el("path", { class: "country" }, this.detail);
    this.govs = geo.governorates.map(g => ({ ...g, f: feature(g.rings), p: el("path", { class: "gov" }, this.detail) }));
    this.tEdge = el("path", { class: "country-edge" }, this.detail);
    this.labels = el("g", { class: "map-labels" }, s);
    this.netG = el("g", {}, s);
    this.links = LINKS.map(() => el("path", { class: "link" }, this.netG));
    this.westLink = el("path", { class: "link west" }, this.netG);
    this.westLabel = el("text", { class: "link-label", "text-anchor": "middle" }, this.netG);
    this.westLabel.textContent = "to Algeria and the European grid";
    this.pulseLayer = el("g", {}, s); this.waveLayer = el("g", {}, s); this.campaignLayer = el("g", {}, s);
    this.nodeG = el("g", {}, s);
    this.nodes = CITIES.map((c, i) => {
      const g = el("g", { class: "node", tabindex: 0, role: "button", "aria-label": `${c.name} node` }, this.nodeG);
      const ripple = el("circle", { r: 9, class: "ripple" }, g);
      el("circle", { r: 15, class: "hit" }, g);
      el("circle", { r: 9, class: "ring" }, g); el("circle", { r: 4.2, class: "core" }, g);
      const label = el("text", { x: c.dx, y: c.dy, class: "city", "text-anchor": c.anchor || "start" }, g); label.textContent = c.name;
      const status = el("text", { x: c.dx, y: c.dy + 15, class: "status", "text-anchor": c.anchor || "start" }, g);
      g.addEventListener("click", e => { e.stopPropagation(); this.onCity(i); });
      return { ...c, g, ripple, status };
    });
    this.furniture = el("g", { class: "furniture" }, s);
    this.draw();
  }

  // ---------------- one frame of geometry for the current camera
  draw() {
    const cam = this.camera(this.k * 3);
    const P = this.P = geoOrthographic().rotate([-cam.lon, -cam.lat]).scale(cam.scale).translate([cam.x, cam.y]).clipAngle(90);
    const geo2d = geoPath(P), path = f => geo2d(f) || "";             // a shape on the far side of the globe draws nothing
    const z = this.k;                                                  // 0 globe .. 1 Tunisia
    this.halo.setAttribute("cx", cam.x); this.halo.setAttribute("cy", cam.y); this.halo.setAttribute("r", cam.scale * 1.12);
    this.halo.setAttribute("opacity", 1 - clamp01((z - 0.5) * 3));
    this.sphere.setAttribute("d", path({ type: "Sphere" }));
    this.grat.setAttribute("d", path(geoGraticule10()));
    const detailOn = clamp01((z - 0.72) / 0.18);
    for (const c of this.countries) c.p.setAttribute("d", path(c.f));
    this.worldG.setAttribute("opacity", 1 - detailOn * 0.85);
    this.svg.style.setProperty("--sync", (1 - clamp01((z - 0.55) / 0.3)).toFixed(3));
    this.detail.setAttribute("opacity", detailOn);
    if (detailOn > 0) {
      for (const n of this.nb) n.p.setAttribute("d", path(n.f));
      const t = path(feature(geo.tunisia));
      this.tShadow.setAttribute("d", t); this.tFill.setAttribute("d", t); this.tEdge.setAttribute("d", t);
      for (const g of this.govs) g.p.setAttribute("d", path(g.f));
    }
    // network: nodes drop in, then the links draw themselves
    const netOn = clamp01((z - 0.86) / 0.1);
    this.nodes.forEach((n, i) => {
      const [x, y] = P([n.lon, n.lat]); n.x = x; n.y = y;
      const ki = clamp01((netOn * 1.6 - i * 0.12));
      n.g.setAttribute("transform", `translate(${x},${y - (1 - ki) * 18})`);
      n.g.setAttribute("opacity", ki);
      n.g.style.setProperty("--c", this.colors[i]); n.status.textContent = this.texts[i];
    });
    const curve = (a, b, bend) => {
      const [x1, y1] = P([a.lon, a.lat]), [x2, y2] = P([b.lon, b.lat]);
      const mx = (x1 + x2) / 2 + (y2 - y1) * bend, my = (y1 + y2) / 2 - (x2 - x1) * bend;
      return `M${x1},${y1} Q${mx},${my} ${x2},${y2}`;
    };
    LINKS.forEach(([a, b], k) => {
      const p = this.links[k]; p.setAttribute("d", curve(CITIES[a], CITIES[b], 0.12));
      const len = p.getTotalLength(); p.style.strokeDasharray = `${len}`; p.style.strokeDashoffset = `${len * (1 - clamp01((netOn - 0.3) * 1.6))}`;
    });
    this.westLink.setAttribute("d", curve(CITIES[1], WEST, -0.1));
    const [wx, wy] = P([WEST.lon, WEST.lat]); this.westXY = [wx, wy];
    this.westLabel.setAttribute("x", wx); this.westLabel.setAttribute("y", wy + 22);
    this.westLink.setAttribute("opacity", netOn); this.westLabel.setAttribute("opacity", netOn);
    // names, scale bar and north arrow only on the finished map
    this.labels.innerHTML = ""; this.furniture.innerHTML = "";
    if (z > 0.95) {
      const name = (text, lon, lat, cls) => { const [x, y] = P([lon, lat]); const t = el("text", { x, y, class: cls }, this.labels); t.textContent = text; };
      name("ALGERIA", 6.4, 33.4, "region"); name("LIBYA", 13.3, 31.3, "region");
      name("Mediterranean Sea", 12.4, 36.7, "sea-name"); name("Gulf of Gabès", 11.05, 33.95, "sea-name small");
      const [ax] = P([10, 31.2]), [bx] = P([10 + 100 / (111.32 * Math.cos(31.2 * Math.PI / 180)), 31.2]), len = bx - ax;
      const sb = el("g", { class: "scale", transform: `translate(${this.W * 0.27},${this.H - 70})` }, this.furniture);
      el("rect", { x: 0, y: 0, width: len / 2, height: 5, class: "dark" }, sb); el("rect", { x: len / 2, y: 0, width: len / 2, height: 5, class: "light" }, sb);
      for (const [t, x] of [["0", 0], ["50", len / 2], ["100 km", len]]) { const tx = el("text", { x, y: 18, "text-anchor": "middle" }, sb); tx.textContent = t; }
      const na = el("g", { class: "north", transform: `translate(${this.W - Math.max(420, this.W * 0.28) + 30},${150})` }, this.furniture);
      el("path", { d: "M0,-18 L7,6 L0,1 L-7,6 Z" }, na); const nt = el("text", { x: 0, y: 22, "text-anchor": "middle" }, na); nt.textContent = "N";
    }
  }

  // ---------------- the cinematic
  play() {
    this.k = 0; this.draw();
    this.intro = { t0: performance.now(), done: false, said: 0 };
    this.host.classList.add("intro");
  }
  skip() { if (!this.intro) return; this.intro.done = true; this.k = 1; this.host.classList.remove("intro"); this.draw(); }
  get ready() { return !this.intro || this.intro.done; }

  pos(i) { const n = this.nodes[i]; const r = this.svg.getBoundingClientRect(); return { x: r.left + n.x * r.width / this.W, y: r.top + n.y * r.height / this.H }; }
  setCity(i, color, text) { this.colors[i] = color; this.texts[i] = text; const n = this.nodes[i]; n.g.style.setProperty("--c", color); n.status.textContent = text; }
  beat(i) { this.ripples[i] = performance.now(); }
  wave() { this.waves.push({ t0: performance.now() }); }
  campaign(ids) {
    this.campaignLayer.innerHTML = ""; this.campaignIds = ids;
    if (!ids?.length) return;
    for (let k = 0; k < ids.length; k++) for (let m = k + 1; m < ids.length; m++) {
      const a = this.nodes[ids[k]], b = this.nodes[ids[m]];
      el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "campaign" }, this.campaignLayer);
    }
  }

  frame() {
    const now = performance.now();
    if (this.intro && !this.intro.done) {
      const t = (now - this.intro.t0) / 1000;
      // 0-2.6 s globe turning toward Europe; 2.6-5.4 s across the Mediterranean; 5.4-8 s down to Tunisia
      const k = t < 2.6 ? (t / 2.6) / 3 : t < 5.4 ? (1 + (t - 2.6) / 2.8) / 3 : (2 + Math.min(1, (t - 5.4) / 2.6)) / 3;
      this.k = Math.min(1, k);
      if (this.intro.said === 0 && t > 0.3) { this.intro.said = 1; this.caption("One grid, one heartbeat: Tunisia is synchronised with Algeria, Morocco and continental Europe.", "#5b4bc4"); }
      if (this.intro.said === 1 && t > 5.6) { this.intro.said = 2; this.caption("Five NABDH nodes share that heartbeat. Never what a family consumes.", "#1f5fbf"); }
      if (t > 8.6) { this.intro.done = true; this.host.classList.remove("intro"); }
      this.draw();
      return;
    }
    if (!this.lastPulse || now - this.lastPulse > 700) {
      this.lastPulse = now;
      for (const p of [...this.links, this.westLink]) this.pulses.push({ p, len: p.getTotalLength(), t0: now, dot: el("circle", { r: 2.6, class: "pulse" }, this.pulseLayer) });
    }
    this.pulses = this.pulses.filter(q => {
      const k = (now - q.t0) / 2200;
      if (k >= 1) { q.dot.remove(); return false; }
      const pt = q.p.getPointAtLength(k * q.len);
      q.dot.setAttribute("cx", pt.x); q.dot.setAttribute("cy", pt.y); q.dot.setAttribute("opacity", Math.sin(k * Math.PI));
      return true;
    });
    this.nodes.forEach((n, i) => {
      const k = (now - this.ripples[i]) / 900, on = k >= 0 && k < 1;
      n.ripple.setAttribute("r", on ? 9 + k * 18 : 9); n.ripple.setAttribute("opacity", on ? (1 - k) * 0.6 : 0);
    });
    this.waves = this.waves.filter(w => {
      const k = (now - w.t0) / 3200;
      if (!w.el) w.el = el("circle", { cx: this.westXY[0], cy: this.westXY[1], class: "wave" }, this.waveLayer);
      if (k >= 1) { w.el.remove(); return false; }
      w.el.setAttribute("r", 20 + k * Math.max(this.W, this.H) * 0.6); w.el.setAttribute("opacity", (1 - k) * 0.8);
      return true;
    });
  }
}
