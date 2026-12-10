// The 3D stage: a whitewashed Tunisian street at dusk (house = patient, ring on the
// ground = its heartbeat) and a Tunisia map for the multi-city view.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { N, PV_HOUSES } from "./sim.js";

const C = {
  plaster: 0xeee7da, plasterShade: 0xd9cfbf, door: 0x1f5fbf, window: 0xffc97a,
  ground: 0x0b1030, road: 0x161c3d, metal: 0x2a3050, ok: 0x4be38a, cable: 0x7fe7ff,
};
export const houseX = j => -27.5 + Math.floor(j / 2) * 5;
export const houseZ = j => (j % 2 === 0 ? -6.2 : 6.2);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// flowing light along a tube: used for the main cable, the service drops and the city links
function flowMaterial(color, speed = 1, dash = 18) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) },
                uSpeed: { value: speed }, uDash: { value: dash }, uGlow: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform float uTime, uSpeed, uDash, uGlow; uniform vec3 uColor; varying vec2 vUv;
      void main(){ float p = fract(vUv.x * uDash - uTime * uSpeed);
        float pulse = smoothstep(0.0, 0.15, p) * (1.0 - smoothstep(0.15, 0.55, p));
        float base = 0.22; gl_FragColor = vec4(uColor * (base + 1.6 * pulse) * uGlow, (base + pulse) * 0.9); }`,
  });
}

function skyDome() {
  const geo = new THREE.SphereGeometry(400, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color(0x0a0f2b) }, mid: { value: new THREE.Color(0x1b2350) },
                horizon: { value: new THREE.Color(0x6b3f6e) }, glow: { value: new THREE.Color(0xe88a5a) } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform vec3 top, mid, horizon, glow; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = mix(mid, top, smoothstep(0.05, 0.6, h));
        c = mix(horizon, c, smoothstep(-0.02, 0.16, h));
        float west = smoothstep(0.2, 1.0, -vP.x) * (1.0 - smoothstep(0.0, 0.12, abs(h - 0.02)));
        c += glow * west * 0.35; gl_FragColor = vec4(c, 1.); }`,
  });
  return new THREE.Mesh(geo, mat);
}

function stars(count = 900) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(0.15 + 0.85 * Math.random());
    p.set([380 * Math.sin(ph) * Math.cos(th), 380 * Math.cos(ph), 380 * Math.sin(ph) * Math.sin(th)], i * 3);
  }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfd6ff, size: 1.1, sizeAttenuation: false, transparent: true, opacity: 0.7 }));
}

function groundMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uWave: { value: -1 }, uWaveColor: { value: new THREE.Color(0x9a9bff) },
                uBase: { value: new THREE.Color(C.ground) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime, uWave; uniform vec3 uWaveColor, uBase; varying vec3 vW;
      void main(){ float d = length(vW.xz); vec3 c = uBase * (1.15 - smoothstep(10., 140., d) * 0.85);
        vec2 g = abs(fract(vW.xz / 5.0) - 0.5); float line = 1.0 - smoothstep(0.0, 0.03, min(g.x, g.y));
        c += vec3(0.05, 0.06, 0.13) * line * 0.45 * (1.0 - smoothstep(14., 48., d));
        if (uWave > 0.0) { float r = abs((vW.x + 140.0) - uWave); c += uWaveColor * exp(-r * r / 18.0) * 1.4; }
        gl_FragColor = vec4(c, 1.); }`,
  });
}

function makeHouse(j) {
  const g = new THREE.Group();
  const rnd = (k) => { const x = Math.sin(j * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const w = 3.0 + rnd(1) * 0.7, d = 3.0 + rnd(2) * 0.6, h = 2.3 + rnd(3) * 1.6;
  const wall = new THREE.MeshStandardMaterial({ color: C.plaster, roughness: 0.92, metalness: 0, emissive: 0x2a2236 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wall);
  body.position.y = h / 2; body.castShadow = body.receiveShadow = true;
  body.userData.house = j; g.add(body);
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.22, d + 0.12),
    new THREE.MeshStandardMaterial({ color: C.plasterShade, roughness: 0.95 }));
  parapet.position.y = h + 0.11; parapet.userData.house = j; g.add(parapet);
  const face = j % 2 === 0 ? 1 : -1;                       // side facing the street
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.45, 0.08),
    new THREE.MeshStandardMaterial({ color: C.door, roughness: 0.6, emissive: C.door, emissiveIntensity: 0.12 }));
  door.position.set(-w * 0.18, 0.73, face * (d / 2 + 0.03)); g.add(door);
  const winMat = new THREE.MeshStandardMaterial({ color: 0x2a2015, emissive: C.window, emissiveIntensity: 1.1 + rnd(4) * 0.8 });
  for (const dx of [w * 0.22]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), winMat);
    win.position.set(dx, h * 0.6, face * (d / 2 + 0.02)); if (face < 0) win.rotation.y = Math.PI; g.add(win);
  }
  const arch = new THREE.Mesh(new THREE.CircleGeometry(0.31, 16, 0, Math.PI), winMat);
  arch.position.set(w * 0.22, h * 0.6 + 0.31, face * (d / 2 + 0.02)); if (face < 0) arch.rotation.y = Math.PI; g.add(arch);
  if (j % 5 === 2) {                                         // a small dome on some roofs
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), wall);
    dome.position.set(-w * 0.15, h + 0.2, 0); g.add(dome);
  }
  if (PV_HOUSES.includes(j)) {                               // rooftop solar (PROSOL)
    const pv = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.06, d * 0.5),
      new THREE.MeshStandardMaterial({ color: 0x1b3a8c, roughness: 0.25, metalness: 0.6, emissive: 0x2244aa, emissiveIntensity: 0.35 }));
    pv.position.set(w * 0.08, h + 0.55, -face * 0.25); pv.rotation.x = -face * 0.42; g.add(pv);
  }
  g.position.set(houseX(j), 0, houseZ(j));
  g.userData = { h, w, d, face, wall, body, winMat };
  return g;
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.quality = 2; this.dpr = Math.min(devicePixelRatio, 1.5);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1200);
    this.clock = new THREE.Clock();
    this.time = 0;
    this.buildStreet();
    this.buildTunisia();
    this.view = "street";
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.06, minDistance: 16, maxDistance: 110,
      maxPolarAngle: 1.38, minPolarAngle: 0.25, enablePan: false, autoRotate: !reduced, autoRotateSpeed: 0.25 });
    this.camera.position.set(30, 24, 42); this.controls.target.set(-3, 0, 0);
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.street, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.85, 0.55, 0.7);
    // glow is blurry anyway: compute it at a fraction of the screen resolution
    const bloomSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => bloomSize(Math.max(1, Math.round(w * this.bloomScale)), Math.max(1, Math.round(h * this.bloomScale)));
    this.bloomScale = 0.5;
    this.composer.addPass(this.renderPass); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.ray = new THREE.Raycaster();
    this.tween = null; this.shake = 0;
    this.resize(); addEventListener("resize", () => this.resize());
  }

  // automatic quality for whatever PC the demo runs on: 2 = full, 1 = lighter, 0 = lightest
  setQuality(q) {
    this.quality = q;
    this.dpr = q === 2 ? Math.min(devicePixelRatio, 1.5) : q === 1 ? 1 : 0.75;
    this.renderer.setPixelRatio(this.dpr);
    this.bloomScale = q === 2 ? 0.5 : 0.35;
    this.bloom.enabled = q > 0;
    if (this.renderer.shadowMap.enabled !== (q === 2)) {
      this.renderer.shadowMap.enabled = q === 2;
      for (const sc of [this.street, this.tunisia]) sc.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    }
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------------- street ----------------
  buildStreet() {
    const s = this.street = new THREE.Scene();
    s.fog = new THREE.FogExp2(0x12183a, 0.0075);
    s.add(skyDome(), stars());
    s.add(new THREE.HemisphereLight(0xa9b6ff, 0x3a2440, 1.05));
    const moon = new THREE.DirectionalLight(0xc9d3ff, 1.15);
    moon.position.set(-40, 60, 30); moon.castShadow = true;
    Object.assign(moon.shadow.camera, { left: -50, right: 50, top: 30, bottom: -30, far: 160 });
    moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0005; s.add(moon);
    const sunset = new THREE.DirectionalLight(0xffa070, 0.9); sunset.position.set(-80, 14, 20); s.add(sunset);
    // warm light spilling from doors and windows onto the street
    for (let x = -26; x <= 30; x += 14) { const l = new THREE.PointLight(0xffb070, 18, 16, 1.6); l.position.set(x, 2.2, 0); s.add(l); }

    this.groundMat = groundMaterial();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), this.groundMat);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(78, 5.2), new THREE.MeshStandardMaterial({ color: C.road, roughness: 0.9 }));
    road.rotation.x = -Math.PI / 2; road.position.set(-3, 0.02, 0); road.receiveShadow = true; s.add(road);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0x3a4270 });
    for (let x = -40; x < 36; x += 4) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.14), dashMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, 0); s.add(m); }

    // transformer: where the street's power comes from, and where the energy balance is checked
    const tx = this.transformer = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: C.metal, roughness: 0.45, metalness: 0.7 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 2.6), metal); body.position.y = 1.8; body.castShadow = true; tx.add(body);
    for (let k = -2; k <= 2; k++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 2.9), metal); fin.position.set(k * 0.5, 1.7, 0); tx.add(fin); }
    this.txLight = new THREE.Mesh(new THREE.SphereGeometry(0.35, 20, 12), new THREE.MeshBasicMaterial({ color: C.cable }));
    this.txLight.position.y = 4.1; tx.add(this.txLight);
    tx.position.set(-36, 0, 0); s.add(tx);
    this.txLabel = new THREE.Vector3(-36, 6.4, 0);

    // poles and the main cable sagging between them
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b3550, roughness: 0.8 });
    const pts = [new THREE.Vector3(-36, 4.1, 0)];
    for (let k = 0; k < 13; k++) {
      const x = -30 + k * 5;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.2, 8), poleMat);
      pole.position.set(x, 2.6, 0); pole.castShadow = true; s.add(pole);
      pts.push(new THREE.Vector3(x - 2.5, 4.55, 0), new THREE.Vector3(x, 5.0, 0));
    }
    this.cableCurve = new THREE.CatmullRomCurve3(pts);
    this.cableMat = flowMaterial(C.cable, 0.9, 26);
    s.add(new THREE.Mesh(new THREE.TubeGeometry(this.cableCurve, 400, 0.07, 6), this.cableMat));

    this.houses = []; this.pickables = [];
    this.rippleGeo = new THREE.RingGeometry(0.92, 1.0, 64);
    for (let j = 0; j < N; j++) {
      const g = makeHouse(j); s.add(g);
      const u = g.userData;
      const color = new THREE.Color(C.ok);
      const halo = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.7, 72),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2; halo.position.set(houseX(j), 0.06, houseZ(j)); s.add(halo);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), new THREE.MeshBasicMaterial({ color }));
      beacon.position.set(houseX(j), u.h + 1.3, houseZ(j)); s.add(beacon);
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.6, 26, 24, 1, true),
        new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          uniforms: { uColor: { value: color.clone() }, uOn: { value: 0 }, uTime: { value: 0 } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
          fragmentShader: `uniform vec3 uColor; uniform float uOn, uTime; varying vec2 vUv;
            void main(){ float a = pow(1.0 - vUv.y, 2.2) * uOn * (0.55 + 0.25 * sin(uTime * 5.0 + vUv.y * 12.0));
              gl_FragColor = vec4(uColor * a * 1.6, a); }` }));
      column.position.set(houseX(j), 13, houseZ(j)); s.add(column);
      // the house's own wire from the street cable
      const attach = this.cableCurve.getPointAt((houseX(j) + 36) / 72).clone();
      const roof = new THREE.Vector3(houseX(j), u.h + 0.1, houseZ(j) - Math.sign(houseZ(j)) * (u.d / 2));
      const mid = attach.clone().lerp(roof, 0.5); mid.y -= 0.45;
      const dropMat = flowMaterial(C.cable, 1.4, 4);
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(attach, mid, roof), 24, 0.035, 5), dropMat));
      const ripples = [0, 1, 2, 3].map(() => {
        const m = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0,
          blending: THREE.AdditiveBlending, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.set(houseX(j), 0.07, houseZ(j)); m.userData.age = 9; s.add(m); return m;
      });
      this.pickables.push(u.body);
      this.houses.push({ g, u, halo, beacon, column, dropMat, ripples, color, target: color.clone(),
                         jitter: 0, frozen: false, hover: 0, roof, wobble: 0, label: new THREE.Vector3(houseX(j), u.h + 2.2, houseZ(j)) });
    }

    // sparks pool (loose connection) and the "missing energy" leak at the transformer
    this.sparks = this.particles(s, 500, 0xffc070, 0.16);
    this.leak = this.particles(s, 400, 0xff8a4d, 0.22);
    this.leakRate = 0;
  }

  particles(scene, n, color, size) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3).fill(-999);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    pts.frustumCulled = false; scene.add(pts);
    return { pts, pos, vel: new Float32Array(n * 3), life: new Float32Array(n), n, next: 0 };
  }
  emit(p, at, spread, up, count) {
    for (let k = 0; k < count; k++) {
      const i = p.next = (p.next + 1) % p.n;
      p.pos.set([at.x, at.y, at.z], i * 3);
      p.vel.set([(Math.random() - 0.5) * spread, up * (0.5 + Math.random()), (Math.random() - 0.5) * spread], i * 3);
      p.life[i] = 1;
    }
  }
  stepParticles(p, dt, gravity) {
    for (let i = 0; i < p.n; i++) {
      if (p.life[i] <= 0) { p.pos[i * 3 + 1] = -999; continue; }
      p.life[i] -= dt * 1.1;
      p.vel[i * 3 + 1] -= gravity * dt;
      for (let a = 0; a < 3; a++) p.pos[i * 3 + a] += p.vel[i * 3 + a] * dt;
    }
    p.pts.geometry.attributes.position.needsUpdate = true;
  }

  // ---------------- Tunisia ----------------
  buildTunisia() {
    const s = this.tunisia = new THREE.Scene();
    s.fog = new THREE.FogExp2(0x0b1030, 0.004);
    s.add(skyDome(), stars());
    s.add(new THREE.HemisphereLight(0x8fa3ff, 0x101030, 0.8));
    const key = new THREE.DirectionalLight(0xffffff, 0.6); key.position.set(-20, 40, 30); s.add(key);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), groundMaterial());
    sea.rotation.x = -Math.PI / 2; sea.position.y = -0.4; s.add(sea); this.seaMat = sea.material;
    sea.material.uniforms.uBase.value = new THREE.Color(0x0a1238);
    const K = 9, toXZ = (lon, lat) => new THREE.Vector2((lon - 9.6) * K, -(lat - 34.0) * K);
    const outline = [[8.6, 36.95], [9.2, 37.25], [9.87, 37.33], [10.25, 37.15], [10.35, 36.9], [11.05, 37.08], [10.95, 36.75],
      [10.55, 36.42], [10.5, 36.15], [10.64, 35.83], [10.95, 35.65], [11.06, 35.4], [11.13, 35.2], [10.8, 34.85],
      [10.6, 34.5], [10.2, 34.25], [10.05, 33.95], [10.4, 33.65], [10.9, 33.6], [11.15, 33.3], [11.56, 33.17],
      [11.5, 32.4], [10.3, 31.7], [10.2, 30.9], [9.5, 30.23], [9.05, 31.4], [9.0, 32.1], [8.3, 32.6], [7.55, 33.2],
      [7.8, 33.9], [8.25, 34.6], [8.3, 35.1], [8.4, 35.7], [8.3, 36.3], [8.45, 36.75]];
    const shape = new THREE.Shape(outline.map(([a, b]) => { const v = toXZ(a, b); return new THREE.Vector2(v.x, -v.y); }));
    const land = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 3 }),
      new THREE.MeshStandardMaterial({ color: 0x1c2552, roughness: 0.85, metalness: 0.1, emissive: 0x0d1538 }));
    land.rotation.x = -Math.PI / 2; s.add(land);
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline.map(([a, b]) => { const v = toXZ(a, b); return new THREE.Vector3(v.x, 1.5, v.y); })),
      new THREE.LineBasicMaterial({ color: 0x7fe7ff, transparent: true, opacity: 0.55 }));
    s.add(edge);
    const cities = [["Bizerte", 9.87, 37.27], ["Tunis", 10.18, 36.8], ["Sousse", 10.64, 35.83], ["Sfax", 10.76, 34.74], ["Gabès", 10.1, 33.88]];
    this.cities = cities.map(([name, lon, lat]) => {
      const p = toXZ(lon, lat);
      const pos = new THREE.Vector3(p.x, 1.5, p.y);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 3, 16), new THREE.MeshBasicMaterial({ color: C.ok }));
      tower.position.copy(pos).add(new THREE.Vector3(0, 1.5, 0)); s.add(tower);
      const halo = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.8, 64), new THREE.MeshBasicMaterial({ color: C.ok, transparent: true, opacity: 0.7,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      halo.rotation.x = -Math.PI / 2; halo.position.copy(pos).add(new THREE.Vector3(0, 0.05, 0)); s.add(halo);
      const ripples = [0, 1, 2].map(() => { const m = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ color: C.ok, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.copy(pos); m.userData.age = 9; s.add(m); return m; });
      return { name, pos, tower, halo, ripples, color: new THREE.Color(C.ok), target: new THREE.Color(C.ok), label: pos.clone().add(new THREE.Vector3(0, 4.3, 0)) };
    });
    // heartbeat-sharing links between neighbouring cities
    this.linkMats = [];
    for (let k = 0; k < this.cities.length - 1; k++) {
      const a = this.cities[k].pos, b = this.cities[k + 1].pos;
      const mid = a.clone().lerp(b, 0.5); mid.y += 5;
      const mat = flowMaterial(0x9a9bff, 0.7, 6); this.linkMats.push(mat);
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 40, 0.09, 6), mat));
    }
    // the shared synchronous grid continues west, into Algeria and on to Europe
    const westMat = flowMaterial(0xe88a5a, 0.5, 10); this.linkMats.push(westMat);
    const w0 = toXZ(10.18, 36.8), w1 = toXZ(6.2, 36.2);
    const a = new THREE.Vector3(w0.x, 1.5, w0.y), b = new THREE.Vector3(w1.x, 1.5, w1.y);
    const m2 = a.clone().lerp(b, 0.5); m2.y += 7;
    s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, m2, b), 40, 0.08, 6), westMat));
    this.westAnchor = b.clone().add(new THREE.Vector3(0, 2, 0));
  }

  // ---------------- API used by the app ----------------
  setView(view) {
    this.view = view;
    this.renderPass.scene = view === "street" ? this.street : this.tunisia;
    if (view === "street") { this.camera.position.set(30, 24, 42); this.controls.target.set(-2, 0, 0); this.controls.maxDistance = 110; }
    else { this.camera.position.set(-38, 62, 46); this.controls.target.set(0, 0, 6); this.controls.maxDistance = 160; }
    this.tween = null;
  }
  setHouse(j, colorHex, { alarm = false, frozen = false, checking = false } = {}) {
    const h = this.houses[j];
    h.target.set(colorHex); h.frozen = frozen; h.alarm = alarm; h.checking = checking;
    h.column.material.uniforms.uColor.value.set(colorHex);
  }
  beat(j, strength) {                     // one heartbeat ring from house j
    const h = this.houses[j]; if (h.frozen) return;
    const r = h.ripples.find(m => m.userData.age >= 1) || h.ripples[0];
    r.userData.age = 0; r.userData.k = Math.min(1.6, 0.6 + strength);
  }
  cityBeat(i) { const c = this.cities[i]; const r = c.ripples.find(m => m.userData.age >= 1) || c.ripples[0]; r.userData.age = 0; r.userData.k = 1.2; }
  setCity(i, colorHex) { this.cities[i].target.set(colorHex); }
  wobble(j, x) { this.houses[j].wobble = x; }
  spark(j) { const h = this.houses[j]; this.emit(this.sparks, h.roof, 3.2, 3.5, 14); }
  setLeak(kw) { this.leakRate = Math.max(0, kw); }
  shockwave() { this.waveT = 0; this.shake = reduced ? 0 : 0.6; }
  setLoad(kw) { this.cableMat.uniforms.uSpeed.value = 0.5 + kw / 30; }
  setDim(x) { for (const h of this.houses) h.u.winMat.emissiveIntensity = (1.2) * x; }
  flyTo(j) {
    if (this.view !== "street") return;
    const x = houseX(j), z = houseZ(j);
    this.tweenTo(new THREE.Vector3(x + 9, 12, z + Math.sign(z) * 20), new THREE.Vector3(x, 1.5, z), 1.3);
    this.controls.autoRotate = false;
  }
  overview() {
    if (this.view === "street") this.tweenTo(new THREE.Vector3(30, 24, 42), new THREE.Vector3(-3, 0, 0), 1.4);
    else this.tweenTo(new THREE.Vector3(-38, 62, 46), new THREE.Vector3(0, 0, 6), 1.4);
  }
  tweenTo(pos, target, dur) {
    this.tween = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: pos, t1: target, k: 0, dur: reduced ? 0.01 : dur };
  }
  pick(clientX, clientY) {
    if (this.view !== "street") return -1;
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.camera);
    const hit = this.ray.intersectObjects(this.pickables, false)[0];
    return hit ? hit.object.userData.house : -1;
  }
  setHover(j) { this.houses.forEach((h, k) => (h.hover = k === j ? 1 : 0)); }
  project(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-p.y * 0.5 + 0.5) * this.canvas.clientHeight, visible: p.z < 1 };
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()); this.time += dt;
    const t = this.time;
    if (this.tween) {
      const tw = this.tween; tw.k = Math.min(1, tw.k + dt / tw.dur);
      const e = tw.k < 0.5 ? 4 * tw.k ** 3 : 1 - (-2 * tw.k + 2) ** 3 / 2;
      this.camera.position.lerpVectors(tw.p0, tw.p1, e); this.controls.target.lerpVectors(tw.t0, tw.t1, e);
      if (tw.k >= 1) this.tween = null;
    }
    this.controls.update();
    if (this.shake > 0) { this.camera.position.x += (Math.random() - 0.5) * this.shake; this.camera.position.y += (Math.random() - 0.5) * this.shake; this.shake *= 0.9; if (this.shake < 0.01) this.shake = 0; }

    this.cableMat.uniforms.uTime.value = t;
    this.groundMat.uniforms.uTime.value = t;
    if (this.waveT !== undefined && this.waveT >= 0) { this.waveT += dt; const r = this.waveT * 70; this.groundMat.uniforms.uWave.value = r; if (r > 320) { this.waveT = -1; this.groundMat.uniforms.uWave.value = -1; } }
    this.txLight.scale.setScalar(1 + 0.15 * Math.sin(t * 6));
    for (const h of this.houses) {
      h.color.lerp(h.target, 0.08);
      h.halo.material.color.copy(h.color); h.beacon.material.color.copy(h.color);
      h.dropMat.uniforms.uColor.value.copy(h.color); h.dropMat.uniforms.uTime.value = t;
      h.dropMat.uniforms.uSpeed.value = h.frozen ? 0 : 1.4;
      const pulse = h.frozen ? 0 : h.wobble;
      h.halo.scale.setScalar(1 + 0.06 * pulse + (h.hover ? 0.08 : 0));
      h.halo.material.opacity = h.frozen ? 0.25 : 0.5 + 0.2 * Math.abs(pulse) + (h.checking ? 0.3 * (0.5 + 0.5 * Math.sin(t * 9)) : 0);
      h.beacon.scale.setScalar(1 + 0.4 * Math.abs(pulse) + (h.alarm ? 0.6 + 0.3 * Math.sin(t * 8) : 0));
      const col = h.column.material.uniforms; col.uTime.value = t; col.uOn.value += ((h.alarm ? 1 : 0) - col.uOn.value) * 0.06;
      if (h.alarm || h.hover) h.u.wall.emissive.copy(h.color).multiplyScalar(h.alarm ? 0.18 + 0.08 * Math.sin(t * 6) : 0.12); else h.u.wall.emissive.setHex(0x2a2236);
      for (const r of h.ripples) {
        const a = r.userData.age += dt * 0.9; if (a > 1) { r.material.opacity = 0; continue; }
        r.scale.setScalar(2.6 + a * 6 * r.userData.k); r.material.opacity = (1 - a) ** 2 * 0.85; r.material.color.copy(h.color);
      }
    }
    for (const c of this.cities || []) {
      c.color.lerp(c.target, 0.08); c.tower.material.color.copy(c.color); c.halo.material.color.copy(c.color);
      for (const r of c.ripples) { const a = r.userData.age += dt * 0.7; if (a > 1) { r.material.opacity = 0; continue; } r.scale.setScalar(1.8 + a * 7); r.material.opacity = (1 - a) ** 2; r.material.color.copy(c.color); }
    }
    for (const m of this.linkMats) m.uniforms.uTime.value = t;
    if (this.seaMat) { this.seaMat.uniforms.uTime.value = t; this.seaMat.uniforms.uWave.value = this.groundMat.uniforms.uWave.value; }
    if (this.leakRate > 0.15 && Math.random() < Math.min(1, this.leakRate)) this.emit(this.leak, new THREE.Vector3(-36, 4.3, 0), 1.2, 2.2, 2);
    this.stepParticles(this.sparks, dt, 9); this.stepParticles(this.leak, dt, -0.6);
    this.composer.render();
  }
}
