// A living Tunisian street: varied whitewashed and ochre houses (one or two floors,
// courtyard walls, roof stairs, water tanks, satellite dishes, laundry, bougainvillea,
// arched blue doors and shutters, iron window grills, a smart-meter box by every door),
// olive and date palm trees, a cobbled street with kerbs, lamps, a few cars and people.
// Textures and the sky come from Poly Haven (CC0), embedded in the page.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { N, PV_HOUSES } from "./sim.js";

export const ROAD_HALF = 2.7, WALK = 1.3;
export const houseX = j => -27.5 + Math.floor(j / 2) * 5;
export const sideOf = j => (j % 2 === 0 ? -1 : 1);       // -1 = north side, +1 = south side

const A = () => window.NABDH_ASSETS || {};
const seeded = s => () => ((s = (s * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- materials
export function loadMaterials(renderer) {
  const tl = new THREE.TextureLoader();
  const tex = (key, repeat = 1, srgb = true) => {
    const src = A()[key];
    if (!src) return null;
    const t = tl.load(src);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const plasterNor = tex("painted_plaster_wall_nor", 1, false);
  const std = o => new THREE.MeshStandardMaterial(o);
  const M = {
    white: std({ map: tex("painted_plaster_wall_diff"), normalMap: plasterNor, roughnessMap: tex("painted_plaster_wall_rough", 1, false), roughness: 1, normalScale: new THREE.Vector2(0.7, 0.7) }),
    clay: std({ map: tex("white_stucco_02_diff"), normalMap: tex("white_stucco_02_nor", 1, false), roughness: 0.95 }),
    ochre: std({ map: tex("patterned_clay_plaster_diff"), normalMap: tex("patterned_clay_plaster_nor", 1, false), roughness: 0.95 }),
    door: std({ map: tex("blue_painted_planks_diff"), normalMap: tex("blue_painted_planks_nor", 1, false), roughness: 0.7 }),
    road: std({ map: tex("cobblestone_floor_08_diff", 1), normalMap: tex("cobblestone_floor_08_nor", 1, false), roughness: 0.95 }),
    sand: std({ map: tex("coast_sand_01_diff", 1), normalMap: tex("coast_sand_01_nor", 1, false), roughness: 1, color: 0xffffff, emissive: 0x3a3226, emissiveIntensity: 1 }),
    stone: std({ color: 0xd9d2c4, roughness: 0.9 }),
    kerb: std({ color: 0xc9c3b8, roughness: 0.85 }),
    glass: std({ color: 0x1d2633, roughness: 0.15, metalness: 0.6 }),
    iron: std({ color: 0x1f2226, roughness: 0.6, metalness: 0.5 }),
    tank: std({ color: 0xe9e6df, roughness: 0.5 }),
    tankBlack: std({ color: 0x2a2c2f, roughness: 0.6 }),
    meter: std({ color: 0xb9bcc0, roughness: 0.5, metalness: 0.3 }),
    leaf: std({ vertexColors: true, roughness: 0.9, flatShading: true }),
    bark: std({ color: 0x7a6250, roughness: 1 }),
    flower: std({ vertexColors: true, roughness: 0.8, flatShading: true }),
    cloth: std({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
    pv: std({ color: 0x1e2f55, roughness: 0.25, metalness: 0.6 }),
  };
  M.grill = makeGrill();
  return M;
}

// an iron window grill drawn once on a canvas (arabesque bars), used with alpha
function makeGrill() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"); g.strokeStyle = "#16181b"; g.lineWidth = 5;
  for (let x = 8; x < 128; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  g.lineWidth = 3;
  for (let y = 16; y < 128; y += 32) for (let x = 8; x < 120; x += 24) { g.beginPath(); g.arc(x + 12, y, 10, 0, Math.PI * 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });
}

export function loadSky(renderer, scenes) {
  const src = A().sky; if (!src) return;
  new RGBELoader().load(src, hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(hdr).texture;
    for (const [sc, k, bg] of scenes) {
      sc.environment = env; sc.environmentIntensity = k;
      if (bg) { sc.background = hdr; sc.backgroundBlurriness = 0.03; sc.backgroundIntensity = 0.9; }
    }
  });
}

// ---------------------------------------------------------------- geometry helpers
// boxes with UVs in metres, so a texture keeps its real scale on any size of wall
function box(w, h, d, uvScale = 0.33) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] * uvScale, uv.getY(i) * dims[f][1] * uvScale);
  }
  return g;
}
function placed(geo, x, y, z, ry = 0, rx = 0, rz = 0, s = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(s, s, s));
  g.applyMatrix4(m);
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
function colored(geo, color) {
  const n = geo.attributes.position.count, c = new Float32Array(n * 3), col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return geo;
}
// collects static pieces per material and merges each material into one mesh
export class Bins {
  constructor() { this.m = new Map(); }
  add(mat, geo) { if (!this.m.has(mat)) this.m.set(mat, []); this.m.get(mat).push(geo); }
  flush(scene, { shadows = true } = {}) {
    for (const [mat, geos] of this.m) {
      const vc = !!mat.vertexColors;
      const list = geos.map(g => {
        for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", ...(vc ? ["color"] : [])].includes(k)) g.deleteAttribute(k);
        if (vc && !g.attributes.color) colored(g, 0xffffff);
        if (!g.attributes.normal) g.computeVertexNormals();
        return g;
      });
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = shadows; mesh.receiveShadow = true; scene.add(mesh);
    }
    this.m.clear();
  }
}
const archShape = (w, h) => {
  const s = new THREE.Shape(), r = w / 2;
  s.moveTo(-r, 0); s.lineTo(-r, h - r); s.absarc(0, h - r, r, Math.PI, 0, true); s.lineTo(r, 0); s.lineTo(-r, 0);
  return s;
};

// ---------------------------------------------------------------- houses
export function makeHouse(j, M, bins) {
  const rnd = seeded(9001 + j * 7919);
  const r = (a, b) => a + (b - a) * rnd();
  const side = sideOf(j), face = -side;                  // facade faces the street
  const w = r(3.4, 4.5), d = r(3.6, 5.2), setback = r(0.1, 1.6);
  const h1 = r(2.7, 3.2), two = rnd() < 0.45, h2 = two ? r(2.5, 2.9) : 0;
  const x = houseX(j) + r(-0.35, 0.35);
  const front = side * (ROAD_HALF + WALK + setback);    // z of the facade
  const cz = front + side * (d / 2);
  const kind = rnd(), base = kind < 0.6 ? M.white : kind < 0.8 ? M.clay : M.ochre;
  const wall = base.clone();
  const tint = base === M.ochre ? new THREE.Color().setHSL(0.08, r(0.1, 0.3), r(0.82, 0.95)) : new THREE.Color().setHSL(0.1, r(0.0, 0.08), r(0.97, 1.0));
  wall.color.copy(tint);

  // ---- walls: ground floor, optional upper floor, parapets, roof stairs, courtyard wall
  const parts = [];
  parts.push(placed(box(w, h1, d), x, h1 / 2, cz));
  let top = h1;
  const upW = two ? w * r(0.55, 0.95) : 0, upD = two ? d * r(0.5, 0.85) : 0;
  const upX = x + (two ? (w - upW) / 2 * (rnd() < 0.5 ? -1 : 1) : 0), upZ = cz + side * (d - upD) / 2;
  if (two) { parts.push(placed(box(upW, h2, upD), upX, h1 + h2 / 2, upZ)); top = h1 + h2; }
  const parapet = (px, py, pz, pw, pd) => {
    const t = 0.14, ph = 0.42;
    parts.push(placed(box(pw + 0.12, ph, t), px, py + ph / 2, pz - pd / 2));
    parts.push(placed(box(pw + 0.12, ph, t), px, py + ph / 2, pz + pd / 2));
    parts.push(placed(box(t, ph, pd), px - pw / 2, py + ph / 2, pz));
    parts.push(placed(box(t, ph, pd), px + pw / 2, py + ph / 2, pz));
  };
  parapet(x, h1, cz, w, d);
  if (two) parapet(upX, top, upZ, upW, upD);
  const stairs = !two && rnd() < 0.4;
  if (stairs) {                                           // outdoor stair up the side wall to the roof terrace
    const sx = x + (w / 2 + 0.45) * (rnd() < 0.5 ? -1 : 1);
    for (let k = 0; k < 8; k++) parts.push(placed(box(0.8, (k + 1) * h1 / 8, 0.42), sx, (k + 1) * h1 / 16, cz + side * (d / 2 - 0.3 - k * 0.42)));
  }
  const yard = rnd() < 0.35 && setback > 0.8;
  if (yard) {                                             // low courtyard wall with a gate gap
    const yz = front - side * 0.05, yh = 1.15, gx = r(-0.6, 0.6);
    parts.push(placed(box(w / 2 + gx - 0.6, yh, 0.18), x - w / 4 + gx / 2 - 0.3, yh / 2, yz));
    parts.push(placed(box(w / 2 - gx - 0.6, yh, 0.18), x + w / 4 + gx / 2 + 0.3, yh / 2, yz));
  }
  const geo = mergeGeometries(parts.map(g => { for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k); return g; }));
  const body = new THREE.Mesh(geo, wall);
  body.castShadow = body.receiveShadow = true; body.userData.house = j;

  // ---- facade: arched blue door with steps, windows with shutters and grills, meter box
  const fz = front + face * 0.02, rotY = face > 0 ? 0 : Math.PI;
  const doorW = r(0.95, 1.2), doorH = r(1.9, 2.25), doorX = x + r(-w * 0.25, w * 0.25);
  bins.add(M.door, placed(new THREE.ShapeGeometry(archShape(doorW, doorH), 12), doorX, 0.12, fz, rotY));
  bins.add(M.stone, placed(box(doorW + 0.5, 0.12, 0.5), doorX, 0.06, front + face * 0.25));
  bins.add(M.stone, placed(new THREE.ShapeGeometry((() => { const s = archShape(doorW + 0.28, doorH + 0.14); s.holes.push(archShape(doorW, doorH)); return s; })(), 12), doorX, 0.12, fz + face * 0.005, rotY));
  const winY = h1 * 0.58, wins = [];
  for (const wx of [x - w * 0.32, x + w * 0.32]) if (Math.abs(wx - doorX) > doorW * 0.9) wins.push([wx, winY]);
  if (two) wins.push([upX + r(-upW * 0.2, upW * 0.2), h1 + h2 * 0.55]);
  for (const [wx, wy] of wins) {
    const ww = 0.78, wh = 1.0;
    bins.add(M.glass, placed(new THREE.ShapeGeometry(archShape(ww, wh), 10), wx, wy - wh / 2, fz + face * 0.002, rotY));
    bins.add(M.grill, placed(new THREE.PlaneGeometry(ww, wh * 0.8), wx, wy - wh * 0.1, fz + face * 0.05, rotY));
    const open = r(0.2, 1.1);                               // shutters, a little open, each house differently
    for (const sgn of [-1, 1]) {
      const sh = box(ww / 2, wh, 0.05, 1.2);
      bins.add(M.door, placed(sh, wx + sgn * (ww / 2 + (ww / 4) * Math.cos(open)), wy, fz + face * (0.03 + (ww / 4) * Math.sin(open)), rotY + sgn * face * open));
    }
  }
  const backZ = front + side * d + side * 0.02, backRot = rotY + Math.PI;
  const smallWin = (wx, wy, wz, rot, ww = 0.6, wh = 0.8) => {
    bins.add(M.glass, placed(new THREE.ShapeGeometry(archShape(ww, wh), 8), wx, wy - wh / 2, wz, rot));
    bins.add(M.grill, placed(new THREE.PlaneGeometry(ww, wh * 0.8), wx, wy - wh * 0.1, wz + Math.cos(rot) * 0.04, rot));
    for (const sgn of [-1, 1]) bins.add(M.door, placed(box(ww / 2, wh, 0.05, 1.2), wx + sgn * Math.cos(rot) * (ww * 0.62), wy, wz + Math.sin(rot) * sgn * (ww * 0.62) * 0 + Math.cos(rot) * 0.05, rot));
  };
  for (const bx of [x - w * 0.25, x + w * 0.25]) if (rnd() < 0.8) smallWin(bx, h1 * 0.6, backZ, backRot);
  if (two && rnd() < 0.7) smallWin(upX, h1 + h2 * 0.55, backZ, backRot);   // the upper floor is flush with the back wall
  const sideX = x + (rnd() < 0.5 ? -1 : 1) * (w / 2 + 0.02);
  if (rnd() < 0.7) bins.add(M.glass, placed(new THREE.ShapeGeometry(archShape(0.55, 0.75), 8), sideX, h1 * 0.55 - 0.37, cz + r(-d * 0.2, d * 0.2), sideX > x ? Math.PI / 2 : -Math.PI / 2));

  // the smart meter, by the door: its light shows what NABDH thinks of it
  const meterPos = new THREE.Vector3(doorX + (doorW / 2 + 0.35) * (rnd() < 0.5 ? -1 : 1), 1.45, front + face * 0.12);
  bins.add(M.meter, placed(box(0.38, 0.5, 0.18), meterPos.x, meterPos.y, meterPos.z));
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1f5fbf }));
  led.position.set(meterPos.x, meterPos.y + 0.12, meterPos.z + face * 0.1);

  // ---- roof life: water tank, satellite dish, solar panel, small dome, laundry
  const roofY = top + 0.02, rx = two ? upX : x, rz = two ? upZ : cz, rw = two ? upW : w, rd = two ? upD : d;
  if (rnd() < 0.7) {
    const tx = rx + r(-rw * 0.3, rw * 0.3), tz = rz + r(-rd * 0.25, rd * 0.25), tw = rnd() < 0.5;
    bins.add(M.iron, placed(box(0.9, 0.5, 0.9), tx, roofY + 0.25, tz));
    bins.add(tw ? M.tank : M.tankBlack, placed(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 14), tx, roofY + 0.95, tz, 0, 0, Math.PI / 2 * (tw ? 0 : 1)));
  }
  if (rnd() < 0.55) {
    const dx = rx + r(-rw * 0.35, rw * 0.35), dz = rz - side * rd * 0.3;
    bins.add(M.tank, placed(new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), dx, roofY + 0.85, dz, r(0, 6), -1.0));
    bins.add(M.iron, placed(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6), dx, roofY + 0.4, dz));
  }
  if (PV_HOUSES.includes(j)) bins.add(M.pv, placed(box(rw * 0.55, 0.05, rd * 0.35), rx, roofY + 0.45, rz + side * rd * 0.15, 0, -side * 0.45));
  if (!two && !stairs && rnd() < 0.25) bins.add(M.white, placed(new THREE.SphereGeometry(0.8, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), x + r(-w * 0.2, w * 0.2), roofY, cz + side * d * 0.15));
  const laundry = rnd() < 0.35 ? { y: roofY + 1.15, x0: rx - rw * 0.35, x1: rx + rw * 0.35, z: rz + side * rd * 0.2 } : null;
  if (laundry) {
    for (const lx of [laundry.x0, laundry.x1]) bins.add(M.iron, placed(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 5), lx, roofY + 0.6, laundry.z));
    bins.add(M.iron, placed(new THREE.CylinderGeometry(0.01, 0.01, laundry.x1 - laundry.x0, 4), (laundry.x0 + laundry.x1) / 2, laundry.y, laundry.z, 0, 0, Math.PI / 2));
  }
  // bougainvillea pouring over a wall
  if (rnd() < 0.4) {
    const bx = x + r(-w * 0.4, w * 0.4), by = (yard ? 1.15 : h1) + 0.1, bz = yard ? front : front + face * 0.15;
    const pinks = [0xd6336c, 0xe64980, 0xc2255c, 0xf06595, 0x5c7a3a];
    for (let k = 0; k < 26; k++) {
      const t = rnd();
      bins.add(M.flower, colored(placed(new THREE.IcosahedronGeometry(r(0.14, 0.3), 0), bx + r(-0.9, 0.9), by - t * t * r(0.4, 1.8), bz + face * r(0.02, 0.2), r(0, 6), r(0, 6)), pinks[Math.floor(rnd() * pinks.length)]));
    }
  }

  return { body, wall, tint, led, h: top, w, d, cx: x, cz, front, face, side, laundry, meterPos,
           label: new THREE.Vector3(x, top + 2.4, cz), ringAt: new THREE.Vector3(meterPos.x, 0.05, front + face * 0.9) };
}

// ---------------------------------------------------------------- trees
export function olive(bins, M, x, z, k) {
  const rnd = seeded(k * 131 + 7), r = (a, b) => a + (b - a) * rnd();
  const s = r(0.8, 1.35); let px = x, py = 0, pz = z;
  for (let seg = 0; seg < 3; seg++) {                       // a gnarled, leaning trunk
    const len = r(0.5, 0.75) * s, lean = r(-0.35, 0.35);
    bins.add(M.bark, placed(new THREE.CylinderGeometry(0.11 * s * (1 - seg * 0.2), 0.17 * s * (1 - seg * 0.15), len, 6), px, py + len / 2, pz, 0, 0, lean));
    px += Math.sin(lean) * -len * 0.6; py += len * 0.92;
  }
  const greens = [0x5f7136, 0x6b7d3c, 0x55662f, 0x748646, 0x667a37];
  for (let b = 0; b < 16; b++) {                            // a broad silver-green crown of small clumps
    const a = rnd() * Math.PI * 2, rad = r(0, 1.3) * s;
    bins.add(M.leaf, colored(placed(new THREE.IcosahedronGeometry(r(0.38, 0.62) * s, 0), px + Math.cos(a) * rad, py + r(-0.15, 0.6) * s, pz + Math.sin(a) * rad * 0.85, r(0, 6), r(0, 6)), greens[b % greens.length]));
  }
}
export function palm(scene, M, x, z, k) {
  const rnd = seeded(k * 977 + 3), r = (a, b) => a + (b - a) * rnd();
  const lean = r(-0.5, 0.5), H = r(6.5, 8.5);
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean * 1.5, H * 0.5, 0), new THREE.Vector3(lean * 1.2, H, lean * 0.4));
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.2, 8), M.bark);
  trunk.castShadow = true;
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = r(0, 6); g.add(trunk);
  const crown = new THREE.Group(); crown.position.copy(curve.getPoint(1)); g.add(crown);
  const leaves = [];
  for (let f = 0; f < 11; f++) {                            // arching fronds made of leaflets
    const len = r(2.4, 3.2), droop = r(0.4, 0.9), dir = (f / 11) * Math.PI * 2 + r(-0.2, 0.2);
    for (let s = 0; s < 9; s++) {
      const t = s / 8, along = t * len, y = Math.sin(t * Math.PI * 0.6) * 0.5 - t * t * droop * 1.6;
      const wide = (1 - t) * 0.42 + 0.08;
      leaves.push(colored(placed(new THREE.BoxGeometry(len / 8.5, 0.02, wide * 2), Math.cos(dir) * along, y, Math.sin(dir) * along, -dir), t < 0.5 ? 0x4f6d28 : 0x5e7d31));
    }
  }
  for (let d = 0; d < 6; d++) leaves.push(colored(placed(new THREE.SphereGeometry(0.13, 6, 5), r(-0.25, 0.25), -0.35, r(-0.25, 0.25)), 0xb5651d));
  const fronds = new THREE.Mesh(mergeGeometries(leaves), M.leaf);
  fronds.castShadow = true; crown.add(fronds);
  scene.add(g);
  return { crown, phase: r(0, 6) };
}

// ---------------------------------------------------------------- street furniture and life
export function streetProps(scene, M, bins) {
  const L = 100;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(L, ROAD_HALF * 2), M.road);
  road.material.map.repeat.set(L / 3, (ROAD_HALF * 2) / 3); road.material.normalMap.repeat.copy(road.material.map.repeat);
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.01, 0); road.receiveShadow = true; scene.add(road);
  for (const s of [-1, 1]) {                                // pavements with kerbs
    bins.add(M.kerb, placed(box(L, 0.16, 0.25), 0, 0.08, s * (ROAD_HALF + 0.12)));
    bins.add(M.stone, placed(box(L, 0.14, WALK - 0.25, 0.6), 0, 0.07, s * (ROAD_HALF + 0.25 + (WALK - 0.25) / 2)));
  }
  const lamps = [];
  for (let x = -40; x <= 40; x += 13) {                     // street lamps, alternating sides
    const s = (Math.round(x / 13) % 2) ? 1 : -1, z = s * (ROAD_HALF + 0.55);
    bins.add(M.iron, placed(new THREE.CylinderGeometry(0.06, 0.09, 4.2, 8), x, 2.1, z));
    bins.add(M.iron, placed(box(0.06, 0.06, 0.9), x, 4.15, z - s * 0.42));
    bins.add(M.tank, placed(new THREE.CylinderGeometry(0.12, 0.2, 0.25, 10), x, 4.02, z - s * 0.85));
    lamps.push([x, z]);
  }
  const cars = [makeCar(0xf2c31b, true), makeCar(0xe9ebee), makeCar(0x9aa3ad), makeCar(0x8c2f2f)];
  cars.forEach(c => scene.add(c));
  cars[1].position.set(-18, 0, ROAD_HALF - 0.95); cars[1].rotation.y = Math.PI;        // parked
  cars[3].position.set(12, 0, -ROAD_HALF + 0.95);                                   // parked
  const moving = [{ car: cars[0], x: -50, z: -1.25, v: 3.2 }, { car: cars[2], x: 35, z: 1.25, v: -2.6 }];
  const people = [];
  const shirts = [0x3b5b92, 0xc0392b, 0xe8e2d0, 0x2f6b4f, 0x8a5a3c, 0x6a4c93, 0xd4a017];
  for (let p = 0; p < 9; p++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.62, 4, 8), new THREE.MeshStandardMaterial({ color: shirts[p % shirts.length], roughness: 0.9 }));
    body.position.y = 0.62; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: 0xb98a63, roughness: 0.8 }));
    head.position.y = 1.18; head.castShadow = true; g.add(head);
    const s = p % 2 ? 1 : -1;
    g.position.set(-40 + p * 9, 0.14, s * (ROAD_HALF + 0.55 + (p % 3) * 0.25)); scene.add(g);
    people.push({ g, v: (p % 3 ? 1 : -1) * (0.7 + (p % 4) * 0.15), phase: p });
  }
  return { moving, people, lamps };
}

function makeCar(color, taxi = false) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.4 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.3, metalness: 0.5 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); };
  add(new THREE.BoxGeometry(3.4, 0.62, 1.5), paint, 0, 0.55, 0);
  add(new THREE.BoxGeometry(1.9, 0.55, 1.36), dark, -0.15, 1.12, 0);
  add(new THREE.BoxGeometry(1.86, 0.08, 1.4), paint, -0.15, 1.42, 0);
  for (const [x, z] of [[1.1, 0.72], [-1.1, 0.72], [1.1, -0.72], [-1.1, -0.72]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 12), dark); w.rotation.x = Math.PI / 2; w.position.set(x, 0.3, z); g.add(w);
  }
  if (taxi) add(new THREE.BoxGeometry(0.5, 0.16, 0.25), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2b0, emissiveIntensity: 0.4 }), -0.15, 1.54, 0);
  return g;
}

export function animateLife(life, palms, houses, t, dt) {
  for (const m of life.moving) {
    m.x += m.v * dt; if (m.x > 52) m.x = -52; if (m.x < -52) m.x = 52;
    m.car.position.set(m.x, 0, m.z); m.car.rotation.y = m.v > 0 ? 0 : Math.PI;
  }
  for (const p of life.people) {
    p.g.position.x += p.v * dt;
    if (p.g.position.x > 44 || p.g.position.x < -46) p.v *= -1;
    p.g.rotation.y = p.v > 0 ? Math.PI / 2 : -Math.PI / 2;
    p.g.position.y = 0.14 + Math.abs(Math.sin(t * 6 + p.phase)) * 0.05;
  }
  for (const p of palms) { p.crown.rotation.z = Math.sin(t * 0.9 + p.phase) * 0.05; p.crown.rotation.x = Math.cos(t * 0.7 + p.phase) * 0.04; }
  for (const h of houses) if (h.cloth) for (const [i, c] of h.cloth.entries()) c.rotation.x = Math.sin(t * 2.2 + i) * 0.25;
}

// laundry pieces swing, so they are separate small meshes
export function addLaundry(scene, M, u) {
  if (!u.laundry) return null;
  const colors = [0xf1f3f5, 0x4dabf7, 0xff8787, 0xffd43b, 0x69db7c, 0xe599f7];
  const out = [], n = 4 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const piece = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.55).translate(0, -0.28, 0),
      new THREE.MeshStandardMaterial({ color: colors[k % colors.length], roughness: 0.9, side: THREE.DoubleSide }));
    piece.position.set(u.laundry.x0 + (k + 0.5) * (u.laundry.x1 - u.laundry.x0) / n, u.laundry.y, u.laundry.z);
    piece.castShadow = true; scene.add(piece); out.push(piece);
  }
  return out;
}

// the end of the street: a mosque with a square Kairouan-style minaret
export function mosque(bins, M) {
  const add = (geo, mat, x, y, z, ry = 0) => bins.add(mat, placed(geo, x, y, z, ry));
  const X = 40, Z = -9;
  add(box(8, 3.6, 9.5), M.white, X, 1.8, Z);
  add(box(8.4, 0.35, 9.9), M.white, X, 3.78, Z);
  add(new THREE.SphereGeometry(2.4, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), M.white, X, 3.95, Z);
  for (let k = -1; k <= 1; k++) add(new THREE.ShapeGeometry(archShape(1.1, 2.1), 12), M.door, X - 4.02, 0, Z + k * 2.7, -Math.PI / 2);
  const mx = X + 2.6, mz = Z + 5.6;
  add(box(2.3, 9, 2.3), M.white, mx, 4.5, mz);
  add(box(2.6, 0.3, 2.6), M.white, mx, 9.1, mz);
  add(box(1.7, 2.2, 1.7), M.white, mx, 10.35, mz);
  add(new THREE.SphereGeometry(0.75, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.white, mx, 11.45, mz);
  for (const [dx, dz, ry] of [[1.16, 0, Math.PI / 2], [-1.16, 0, -Math.PI / 2], [0, 1.16, 0], [0, -1.16, Math.PI]])
    add(new THREE.ShapeGeometry(archShape(0.5, 1.0), 8), M.door, mx + dx, 6.6, mz + dz, ry);
  return new THREE.Vector3(mx, 12.5, mz);
}
