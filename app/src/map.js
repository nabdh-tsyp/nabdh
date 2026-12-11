// The five-city view as a real map: Natural Earth borders (public domain) in a
// Mercator projection, governorates, neighbours, graticule, scale bar, north arrow,
// the shared grid between NABDH nodes, and the events that travel across it.
import { geoMercator, geoPath, geoGraticule10, geoDistance } from "d3-geo";
import geo from "../assets/geo/tunisia.json";

const NS = "http://www.w3.org/2000/svg";
export const CITIES = [
  { name: "Bizerte", lon: 9.87, lat: 37.27, dx: 12, dy: -6 },
  { name: "Tunis", lon: 10.18, lat: 36.8, dx: 14, dy: 4 },
  { name: "Sousse", lon: 10.64, lat: 35.83, dx: 14, dy: 4 },
  { name: "Sfax", lon: 10.76, lat: 34.74, dx: 14, dy: 4, live: true },
  { name: "Gabès", lon: 10.1, lat: 33.88, dx: -14, dy: 4, anchor: "end" },
];
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4]];
const WEST = { lon: 7.2, lat: 36.2 };          // the interconnection toward Algeria and Europe

const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e); return e;
};
const feature = rings => ({ type: "Feature", geometry: { type: "MultiPolygon", coordinates: rings.map(r => [r]) } });

export class TunisiaMap {
  constructor(host) {
    this.host = host;
    this.svg = el("svg", { class: "map", role: "img", "aria-label": "Map of Tunisia with five NABDH nodes" }, host);
    this.nodes = []; this.pulses = []; this.waves = []; this.flash = 0;
    this.build();
    addEventListener("resize", () => this.build());
  }

  build() {
    const W = this.host.clientWidth || innerWidth, H = this.host.clientHeight || innerHeight;
    this.svg.innerHTML = ""; this.svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    // fit Tunisia into the space between the header, the dock and the side panels
    const pad = { l: Math.max(80, W * 0.12), r: Math.max(80, W * 0.3), t: 110, b: 120 };
    const P = this.proj = geoMercator().fitExtent([[pad.l, pad.t], [W - pad.r, H - pad.b]], feature(geo.tunisia));
    const path = geoPath(P);
    const defs = el("defs", {}, this.svg);
    const hatch = el("pattern", { id: "sea-lines", width: 6, height: 6, patternUnits: "userSpaceOnUse" }, defs);
    el("rect", { width: 6, height: 6, fill: "#dbe5ec" }, hatch);

    el("rect", { x: 0, y: 0, width: W, height: H, class: "sea" }, this.svg);
    el("path", { d: path(geoGraticule10()), class: "graticule" }, this.svg);
    const land = el("g", {}, this.svg);
    for (const [name, rings] of Object.entries(geo.neighbours)) el("path", { d: path(feature(rings)), class: "neighbour", "data-name": name }, land);
    el("path", { d: path(feature(geo.tunisia)), class: "country-shadow" }, land);
    el("path", { d: path(feature(geo.tunisia)), class: "country" }, land);
    for (const g of geo.governorates) el("path", { d: path(feature(g.rings)), class: "gov" }, land);
    el("path", { d: path(feature(geo.tunisia)), class: "country-edge" }, land);

    // neighbour and sea names, in the cartographer's quiet italic
    const name = (text, lon, lat, cls) => { const [x, y] = P([lon, lat]); const t = el("text", { x, y, class: cls }, this.svg); t.textContent = text; };
    name("ALGERIA", 6.2, 33.4, "region"); name("LIBYA", 13.4, 31.2, "region");
    name("Mediterranean Sea", 12.6, 36.6, "sea-name"); name("Gulf of Gabès", 11.1, 33.9, "sea-name small");

    // the shared synchronous grid: backbone between nodes and the link west
    const grid = el("g", { class: "grid" }, this.svg);
    this.links = [];
    const curve = (a, b, bend = 0.12) => {
      const [x1, y1] = P(a), [x2, y2] = P(b), mx = (x1 + x2) / 2 + (y2 - y1) * bend, my = (y1 + y2) / 2 - (x2 - x1) * bend;
      return `M${x1},${y1} Q${mx},${my} ${x2},${y2}`;
    };
    for (const [a, b] of LINKS) {
      const p = el("path", { d: curve([CITIES[a].lon, CITIES[a].lat], [CITIES[b].lon, CITIES[b].lat]), class: "link" }, grid);
      this.links.push(p);
    }
    const west = el("path", { d: curve([CITIES[1].lon, CITIES[1].lat], [WEST.lon, WEST.lat], -0.1), class: "link west" }, grid);
    this.links.push(west);
    const [wx, wy] = P([WEST.lon, WEST.lat]);
    const wl = el("text", { x: wx - 6, y: wy - 10, class: "link-label", "text-anchor": "end" }, this.svg);
    wl.textContent = "to Algeria and the European grid";
    this.westXY = [wx, wy];
    this.pulseLayer = el("g", {}, this.svg);
    this.waveLayer = el("g", {}, this.svg);
    this.campaignLayer = el("g", {}, this.svg);

    // nodes
    this.nodeLayer = el("g", {}, this.svg);
    this.nodes = CITIES.map((c, i) => {
      const [x, y] = P([c.lon, c.lat]);
      const g = el("g", { class: "node", transform: `translate(${x},${y})` }, this.nodeLayer);
      const ripple = el("circle", { r: 9, class: "ripple" }, g);
      el("circle", { r: 9, class: "ring" }, g);
      el("circle", { r: 4.2, class: "core" }, g);
      const label = el("text", { x: c.dx, y: c.dy, class: "city", "text-anchor": c.anchor || "start" }, g);
      label.textContent = c.name;
      const status = el("text", { x: c.dx, y: c.dy + 15, class: "status", "text-anchor": c.anchor || "start" }, g);
      status.textContent = c.live ? "live street, in step" : "in step";
      return { ...c, x, y, g, ripple, status, color: "#1f5fbf", rippleT: -9 };
    });

    // scale bar and north arrow
    const km = 100, [cx, cy] = P([10, 31.2]);
    const lonPerKm = 1 / (111.32 * Math.cos(31.2 * Math.PI / 180));
    const [x2] = P([10 + km * lonPerKm, 31.2]);
    const sb = el("g", { class: "scale", transform: `translate(${pad.l},${H - pad.b + 50})` }, this.svg);
    const len = x2 - cx;
    el("rect", { x: 0, y: 0, width: len / 2, height: 5, class: "dark" }, sb);
    el("rect", { x: len / 2, y: 0, width: len / 2, height: 5, class: "light" }, sb);
    for (const [t, x] of [["0", 0], ["50", len / 2], ["100 km", len]]) { const tx = el("text", { x, y: 18, "text-anchor": "middle" }, sb); tx.textContent = t; }
    const na = el("g", { class: "north", transform: `translate(${W - pad.r + 40},${pad.t + 10})` }, this.svg);
    el("path", { d: "M0,-18 L7,6 L0,1 L-7,6 Z" }, na);
    const nt = el("text", { x: 0, y: 22, "text-anchor": "middle" }, na); nt.textContent = "N";
  }

  pos(i) { const n = this.nodes[i]; const r = this.svg.getBoundingClientRect(), vb = this.svg.viewBox.baseVal; return { x: r.left + n.x * r.width / vb.width, y: r.top + n.y * r.height / vb.height }; }
  setCity(i, color, text) { const n = this.nodes[i]; if (!n) return; n.color = color; n.g.style.setProperty("--c", color); if (text) n.status.textContent = text; }
  beat(i) { const n = this.nodes[i]; if (n) n.rippleT = performance.now(); }

  // a real grid event: a wave arrives from the west and reaches every node
  wave() { this.waves.push({ t0: performance.now() }); }
  // one attacker in several cities: red links between the affected nodes
  campaign(ids) {
    this.campaignLayer.innerHTML = "";
    if (!ids?.length) return;
    const pts = ids.map(i => this.nodes[i]);
    for (let k = 0; k < pts.length; k++) for (let m = k + 1; m < pts.length; m++)
      el("line", { x1: pts[k].x, y1: pts[k].y, x2: pts[m].x, y2: pts[m].y, class: "campaign" }, this.campaignLayer);
  }

  frame() {
    const now = performance.now();
    // heartbeat pulses travelling along every grid link
    if (!this.lastPulse || now - this.lastPulse > 700) {
      this.lastPulse = now;
      for (const p of this.links) this.pulses.push({ p, len: p.getTotalLength(), t0: now, dot: el("circle", { r: 2.6, class: "pulse" }, this.pulseLayer) });
    }
    this.pulses = this.pulses.filter(q => {
      const k = (now - q.t0) / 2200;
      if (k >= 1) { q.dot.remove(); return false; }
      const pt = q.p.getPointAtLength(k * q.len);
      q.dot.setAttribute("cx", pt.x); q.dot.setAttribute("cy", pt.y); q.dot.setAttribute("opacity", Math.sin(k * Math.PI));
      return true;
    });
    for (const n of this.nodes) {
      const k = (now - n.rippleT) / 900;
      n.ripple.setAttribute("r", k >= 0 && k < 1 ? 9 + k * 18 : 9);
      n.ripple.setAttribute("opacity", k >= 0 && k < 1 ? (1 - k) * 0.6 : 0);
    }
    this.waves = this.waves.filter(w => {
      const k = (now - w.t0) / 3200;
      if (!w.el) w.el = el("circle", { cx: this.westXY[0], cy: this.westXY[1], class: "wave" }, this.waveLayer);
      if (k >= 1) { w.el.remove(); return false; }
      w.el.setAttribute("r", 20 + k * Math.max(innerWidth, innerHeight) * 0.6);
      w.el.setAttribute("opacity", (1 - k) * 0.8);
      return true;
    });
  }
}

export const distanceKm = (a, b) => geoDistance([a.lon, a.lat], [b.lon, b.lat]) * 6371;
