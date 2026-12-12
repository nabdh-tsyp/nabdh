// A realistic Tunisian residential street, as a utility's digital twin would show it:
// varied whitewashed and beige houses (one or two floors, courtyard walls, roof stairs,
// recessed arched openings, blue shutters, iron grills, plinth bands, coping, water
// tanks, rooftop solar), a smart-meter box by every door, a cobbled street with kerbs
// and lamps, concrete poles, the low-voltage cable and a transformer kiosk.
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
    tank: std({ color: 0xf1f0ec, roughness: 0.4 }),
    tankBlack: std({ color: 0x2a2c2f, roughness: 0.6 }),
    meter: std({ color: 0xb9bcc0, roughness: 0.5, metalness: 0.3 }),
    leaf: std({ vertexColors: true, roughness: 0.9, flatShading: true }),
    bark: std({ color: 0x7a6250, roughness: 1 }),
    flower: std({ vertexColors: true, roughness: 0.8, flatShading: true }),
    cloth: std({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
    pv: std({ color: 0x1e2f55, roughness: 0.25, metalness: 0.6 }),
    plinth: std({ color: 0xb8ab95, roughness: 0.95 }),
    coping: std({ color: 0xe6e0d4, roughness: 0.9 }),
    concrete: std({ color: 0xbdb8ae, roughness: 0.95 }),
    steel: std({ color: 0x6f7a72, roughness: 0.55, metalness: 0.5 }),
  };
  return M;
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

  // ---- facade: recessed openings (an extruded stone frame gives each one real depth)
  const fz = front + face * 0.01, rotY = face > 0 ? 0 : Math.PI;
  const framed = (shapeOuter, shapeInner, depth) => { const s = shapeOuter; s.holes.push(shapeInner); return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 12 }); };
  const doorW = r(0.95, 1.15), doorH = r(2.0, 2.25), doorX = x + r(-w * 0.22, w * 0.22);
  bins.add(M.door, placed(new THREE.ShapeGeometry(archShape(doorW, doorH), 12), doorX, 0.14, fz, rotY));
  bins.add(M.stone, placed(framed(archShape(doorW + 0.34, doorH + 0.17), archShape(doorW, doorH), 0.16), doorX, 0.14, fz, rotY));
  bins.add(M.stone, placed(box(doorW + 0.6, 0.14, 0.45), doorX, 0.07, front + face * 0.22));
  const winY = h1 * 0.56, wins = [];
  for (const wx of [x - w * 0.3, x + w * 0.3]) if (Math.abs(wx - doorX) > doorW * 0.95) wins.push([wx, winY, fz, rotY]);
  if (two) wins.push([upX + r(-upW * 0.15, upW * 0.15), h1 + h2 * 0.55, upZ - side * upD / 2 + face * 0.01, rotY]);   // on the set-back upper wall, not in mid-air
  const backZ = front + side * d + side * 0.01, backRot = rotY + Math.PI;
  for (const bx of [x - w * 0.24, x + w * 0.24]) if (rnd() < 0.75) wins.push([bx, h1 * 0.6, backZ, backRot, 0.62, 0.82]);
  if (two && rnd() < 0.7) wins.push([upX, h1 + h2 * 0.55, backZ, backRot, 0.62, 0.82]);
  for (const [wx, wy, wz, rot, ww = 0.8, wh = 1.05] of wins) {
    bins.add(M.glass, placed(new THREE.ShapeGeometry(archShape(ww, wh), 10), wx, wy - wh / 2, wz, rot));
    bins.add(M.stone, placed(framed(archShape(ww + 0.24, wh + 0.12), archShape(ww, wh), 0.12), wx, wy - wh / 2 - 0.06, wz, rot));
    bins.add(M.stone, placed(box(ww + 0.34, 0.07, 0.2), wx, wy - wh / 2 - 0.07, wz + Math.cos(rot) * 0.08, rot));   // sill
    // wrought-iron grill as real bars inside the arch: vertical bars stop where the arch curves
    const gz = wz + Math.cos(rot) * 0.07, cs = Math.cos(rot), rr = ww / 2, base = wy - wh / 2, spring = base + wh - rr;
    for (let k = 1; k <= 4; k++) {
      const bx = -rr + (ww * k) / 5, topY = spring + Math.sqrt(Math.max(0, rr * rr - bx * bx)) - 0.03;
      const len = topY - (base + 0.02);
      bins.add(M.iron, placed(new THREE.CylinderGeometry(0.014, 0.014, len, 6), wx + cs * bx, base + 0.02 + len / 2, gz, rot));
    }
    for (const hy of [base + wh * 0.3, spring - 0.02]) bins.add(M.iron, placed(box(ww - 0.04, 0.025, 0.025), wx, hy, gz, rot));
    // louvred shutters folded flat against the wall on both sides, touching the stone frame
    if (rnd() < 0.85) for (const sgn of [-1, 1]) {
      const sx = wx + cs * sgn * (ww / 2 + 0.12 + ww * 0.24), sz = wz + cs * 0.03;
      bins.add(M.door, placed(box(ww * 0.46, wh * 0.86, 0.04, 1.2), sx, base + wh * 0.45, sz, rot));
      for (let k = 1; k < 7; k++) bins.add(M.iron, placed(box(ww * 0.44, 0.012, 0.012), sx, base + 0.06 + k * wh * 0.115, sz + cs * 0.025, rot));
    }
  }
  // plinth band where walls get dirty, coping on parapets, drain spouts through the parapet
  bins.add(M.plinth, placed(box(w + 0.06, 0.42, d + 0.06, 0.5), x, 0.21, cz));
  for (const [px, pz, pw, pd, py] of [[x, cz, w, d, h1], ...(two ? [[upX, upZ, upW, upD, top]] : [])])
    for (const [cx2, cz2, cw, cd] of [[px, pz - pd / 2, pw + 0.24, 0.24], [px, pz + pd / 2, pw + 0.24, 0.24], [px - pw / 2, pz, 0.24, pd], [px + pw / 2, pz, 0.24, pd]])
      bins.add(M.coping, placed(box(cw, 0.06, cd), cx2, py + 0.45, cz2));
  for (const sx of [x - w * 0.42, x + w * 0.42]) if (rnd() < 0.6) bins.add(M.stone, placed(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 8), sx, h1 + 0.08, front + face * 0.2, 0, Math.PI / 2));

  // the smart meter by the door, with its conduit: its light shows what NABDH thinks of it
  const meterPos = new THREE.Vector3(doorX + (doorW / 2 + 0.42) * (rnd() < 0.5 ? -1 : 1), 1.5, front + face * 0.11);
  bins.add(M.meter, placed(box(0.38, 0.5, 0.18), meterPos.x, meterPos.y, meterPos.z));
  bins.add(M.iron, placed(new THREE.CylinderGeometry(0.025, 0.025, h1 - 1.75, 6), meterPos.x, (h1 + 1.75) / 2, front + face * 0.05));
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1f5fbf }));
  led.position.set(meterPos.x, meterPos.y + 0.13, meterPos.z + face * 0.1);

  // ---- roof: white water tanks on stands, rooftop solar on PROSOL homes, the odd small dome
  const roofY = top + 0.02, rx = two ? upX : x, rz = two ? upZ : cz, rw = two ? upW : w, rd = two ? upD : d;
  if (rnd() < 0.5) {
    const tx = rx + r(-rw * 0.25, rw * 0.25), tz = rz + r(-rd * 0.2, rd * 0.2);
    for (const [lx, lz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) bins.add(M.iron, placed(box(0.05, 0.5, 0.05), tx + lx, roofY + 0.25, tz + lz));
    bins.add(M.tank, placed(new THREE.CylinderGeometry(0.45, 0.45, 1.05, 20), tx, roofY + 1.02, tz));
  }
  if (PV_HOUSES.includes(j)) bins.add(M.pv, placed(box(rw * 0.55, 0.05, rd * 0.35), rx, roofY + 0.45, rz + side * rd * 0.15, 0, -side * 0.45));
  if (!two && !stairs && rnd() < 0.15) bins.add(M.white, placed(new THREE.SphereGeometry(0.8, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), x + r(-w * 0.2, w * 0.2), roofY, cz + side * d * 0.15));

  return { body, wall, tint, led, h: top, w, d, cx: x, cz, front, face, side, laundry: null, meterPos,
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
  return { moving: [], people: [], lamps };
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
