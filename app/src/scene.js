// The 3D stage: a daylight scale model of a whitewashed Tunisian street (house = patient,
// thin ink ring on the ground = its heartbeat) and a Tunisia relief map for the city view.
// No neon, no glow: colour appears only where something is wrong.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { HorizontalTiltShiftShader } from "three/addons/shaders/HorizontalTiltShiftShader.js";
import { VerticalTiltShiftShader } from "three/addons/shaders/VerticalTiltShiftShader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { N, PV_HOUSES } from "./sim.js";

const C = {
  plaster: 0xf6f2ea, plasterShade: 0xe9e2d6, door: 0x1f5fbf, glass: 0x2b3d5c,
  ground: 0xe2cfa9, road: 0xb8ad9c, metal: 0x8b8f99, ok: 0x1f5fbf, ink: 0x2b2f3a,
};
export const houseX = j => -27.5 + Math.floor(j / 2) * 5;
export const houseZ = j => (j % 2 === 0 ? -6.2 : 6.2);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// flowing light along a tube: used for the main cable, the service drops and the city links
function flowMaterial(color, speed = 1, dash = 18) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uInk: { value: new THREE.Color(0x2b2f3a) },
                uSpeed: { value: speed }, uDash: { value: dash }, uGlow: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform float uTime, uSpeed, uDash, uGlow; uniform vec3 uColor, uInk; varying vec2 vUv;
      void main(){ float p = fract(vUv.x * uDash - uTime * uSpeed);
        float pulse = smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.08, 0.3, p));
        gl_FragColor = vec4(mix(uInk, uColor, pulse), 0.9); }`,
  });
}

function skyDome() {
  const geo = new THREE.SphereGeometry(400, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color(0x9fb4c4) }, mid: { value: new THREE.Color(0xc9d4dc) },
                horizon: { value: new THREE.Color(0xdcdedc) }, glow: { value: new THREE.Color(0xffffff) } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform vec3 top, mid, horizon, glow; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = mix(mid, top, smoothstep(0.05, 0.6, h));
        c = mix(horizon, c, smoothstep(-0.02, 0.16, h));
        float west = smoothstep(0.2, 1.0, -vP.x) * (1.0 - smoothstep(0.0, 0.12, abs(h - 0.02)));
        c += glow * west * 0.05; gl_FragColor = vec4(c, 1.); }`,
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
    uniforms: { uTime: { value: 0 }, uWave: { value: -1 }, uWaveColor: { value: new THREE.Color(0x5b4bc4) },
                uBase: { value: new THREE.Color(C.ground) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime, uWave; uniform vec3 uWaveColor, uBase; varying vec3 vW;
      void main(){ float d = length(vW.xz); vec3 c = uBase * (1.0 - smoothstep(20., 60., d) * 0.08);
        vec2 g = abs(fract(vW.xz / vec2(5.0, 6.2)) - 0.5); float line = 1.0 - smoothstep(0.0, 0.012, min(g.x, g.y));
        c -= vec3(0.05, 0.05, 0.04) * line * (1.0 - smoothstep(18., 40., d));
        if (uWave > 0.0) { float r = abs((vW.x + 140.0) - uWave); c = mix(c, uWaveColor, exp(-r * r / 10.0) * 0.55); }
        gl_FragColor = vec4(c, 1.); }`,
  });
}

function makeHouse(j) {
  const g = new THREE.Group();
  const rnd = (k) => { const x = Math.sin(j * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const w = 3.0 + rnd(1) * 0.7, d = 3.0 + rnd(2) * 0.6, h = 2.3 + rnd(3) * 1.6;
  const wall = new THREE.MeshStandardMaterial({ color: C.plaster, roughness: 0.95, metalness: 0, emissive: 0x000000 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wall);
  body.position.y = h / 2; body.castShadow = body.receiveShadow = true;
  body.userData.house = j; g.add(body);
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.22, d + 0.12),
    new THREE.MeshStandardMaterial({ color: C.plasterShade, roughness: 0.95 }));
  parapet.position.y = h + 0.11; parapet.userData.house = j; g.add(parapet);
  const face = j % 2 === 0 ? 1 : -1;                       // side facing the street
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.45, 0.08),
    new THREE.MeshStandardMaterial({ color: C.door, roughness: 0.55 }));
  door.position.set(-w * 0.18, 0.73, face * (d / 2 + 0.03)); g.add(door);
  const winMat = new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.2, metalness: 0.3, emissive: 0xffd9a0, emissiveIntensity: 0 });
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
      new THREE.MeshStandardMaterial({ color: 0x23355e, roughness: 0.3, metalness: 0.5 }));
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
    this.renderer.toneMappingExposure = 1.0;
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
    this.camera.position.set(30, 30, 56); this.controls.target.set(1, 0, 0);
    // 8-bit buffers: half the memory traffic of the default half-float ones, no visible difference here
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType }));
    this.renderPass = new RenderPass(this.street, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.85, 0.55, 0.7);
    // glow is blurry anyway: compute it at a fraction of the screen resolution
    const bloomSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => bloomSize(Math.max(1, Math.round(w * this.bloomScale)), Math.max(1, Math.round(h * this.bloomScale)));
    this.bloomScale = 0.5;
    this.bloom.enabled = false;
    // ambient occlusion: the soft contact shadow that makes white models read as solid
    this.gtao = new GTAOPass(this.street, this.camera, 1, 1);
    this.gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.15, samples: 8 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 6 });
    this.gtao.blendIntensity = 0.95;
    const aoSize = this.gtao.setSize.bind(this.gtao);
    this.gtao.setSize = (w, h) => aoSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    // tilt-shift: a sharp band around the subject, blur above and below, like a photographed scale model
    this.hTilt = new ShaderPass(HorizontalTiltShiftShader);
    this.vTilt = new ShaderPass(VerticalTiltShiftShader);
    this.composer.addPass(this.renderPass); this.composer.addPass(this.gtao);
    this.composer.addPass(this.hTilt); this.composer.addPass(this.vTilt);
    this.composer.addPass(new OutputPass());
    this.focusY = 0.5;
    this.ray = new THREE.Raycaster();
    this.tween = null; this.shake = 0;
    this.resize(); addEventListener("resize", () => this.resize());
  }

  // automatic quality for whatever PC the demo runs on: 2 = full, 1 = lighter, 0 = lightest
  setQuality(q) {
    this.quality = q;
    this.dpr = q === 2 ? Math.min(devicePixelRatio, 1.5) : q === 1 ? 1 : 0.75;
    this.renderer.setPixelRatio(this.dpr);
    this.gtao.enabled = q === 2;
    this.hTilt.enabled = this.vTilt.enabled = q >= 1;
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
    if (this.hTilt) { this.hTilt.uniforms.h.value = 2.2 / w; this.vTilt.uniforms.v.value = 2.2 / h; }
  }

  // ---------------- street ----------------
  studioLight(scene, k) {
    this.pmrem ||= new THREE.PMREMGenerator(this.renderer);
    this.envTex ||= this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = this.envTex; scene.environmentIntensity = k;
  }

  buildStreet() {
    const s = this.street = new THREE.Scene();
    this.studioLight(s, 0.45);
    s.fog = new THREE.FogExp2(0xc9d2d8, 0.0035);
    s.add(skyDome());
    s.add(new THREE.HemisphereLight(0xf4f7ff, 0xb8a27c, 0.95));
    const moon = new THREE.DirectionalLight(0xfff0da, 3.1);
    moon.position.set(-30, 46, 34); moon.castShadow = true;
    Object.assign(moon.shadow.camera, { left: -55, right: 55, top: 34, bottom: -34, far: 170 });
    moon.shadow.radius = 3;
    moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0005; s.add(moon);
    const fill = new THREE.DirectionalLight(0xdde8ff, 0.45); fill.position.set(40, 20, -30); s.add(fill);

    // the street is a scale model standing on a plinth, on a studio floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: 0xc6ced4, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -2.4; floor.receiveShadow = true; s.add(floor);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(86, 2.4, 40), new THREE.MeshStandardMaterial({ color: 0xcdbd9f, roughness: 0.9 }));
    plinth.position.set(-3, -1.21, 0); plinth.receiveShadow = plinth.castShadow = true; s.add(plinth);
    this.groundMat = groundMaterial();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(86, 40), this.groundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.x = -3; ground.receiveShadow = true; s.add(ground);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(78, 5.2), new THREE.MeshStandardMaterial({ color: C.road, roughness: 0.9 }));
    road.rotation.x = -Math.PI / 2; road.position.set(-3, 0.02, 0); road.receiveShadow = true; s.add(road);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xf3efe7 });
    for (let x = -40; x < 36; x += 4) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.14), dashMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, 0); s.add(m); }

    // transformer: where the street's power comes from, and where the energy balance is checked
    const tx = this.transformer = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: C.metal, roughness: 0.45, metalness: 0.7 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 2.6), metal); body.position.y = 1.8; body.castShadow = true; tx.add(body);
    for (let k = -2; k <= 2; k++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 2.9), metal); fin.position.set(k * 0.5, 1.7, 0); tx.add(fin); }
    this.txLight = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 12), new THREE.MeshBasicMaterial({ color: C.ok }));
    this.txLight.position.y = 4.1; tx.add(this.txLight);
    tx.position.set(-36, 0, 0); s.add(tx);
    this.txLabel = new THREE.Vector3(-36, 6.4, 0);
    this.decorate(s);

    // poles and the main cable sagging between them
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x9a8f80, roughness: 0.9 });
    const pts = [new THREE.Vector3(-36, 4.1, 0)];
    for (let k = 0; k < 13; k++) {
      const x = -30 + k * 5;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.2, 8), poleMat);
      pole.position.set(x, 2.6, 0); pole.castShadow = true; s.add(pole);
      pts.push(new THREE.Vector3(x - 2.5, 4.55, 0), new THREE.Vector3(x, 5.0, 0));
    }
    this.cableCurve = new THREE.CatmullRomCurve3(pts);
    this.cableMat = flowMaterial(C.ok, 0.9, 26);
    s.add(new THREE.Mesh(new THREE.TubeGeometry(this.cableCurve, 400, 0.05, 6), this.cableMat));

    this.houses = []; this.pickables = [];
    this.rippleGeo = new THREE.RingGeometry(0.975, 1.0, 96);
    for (let j = 0; j < N; j++) {
      const g = makeHouse(j); s.add(g);
      const u = g.userData;
      const color = new THREE.Color(C.ok);
      const halo = new THREE.Mesh(new THREE.RingGeometry(2.62, 2.7, 96),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2; halo.position.set(houseX(j), 0.06, houseZ(j)); s.add(halo);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), new THREE.MeshBasicMaterial({ color }));
      beacon.position.set(houseX(j), u.h + 1.3, houseZ(j)); s.add(beacon);
      const column = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.1, 14, 32, 1, true),
        new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { uColor: { value: color.clone() }, uOn: { value: 0 }, uTime: { value: 0 } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
          fragmentShader: `uniform vec3 uColor; uniform float uOn, uTime; varying vec2 vUv;
            void main(){ float a = pow(1.0 - vUv.y, 3.0) * uOn * (0.28 + 0.07 * sin(uTime * 4.0));
              gl_FragColor = vec4(uColor, a); }` }));
      column.position.set(houseX(j), 7, houseZ(j)); s.add(column);
      // the house's own wire from the street cable
      const attach = this.cableCurve.getPointAt((houseX(j) + 36) / 72).clone();
      const roof = new THREE.Vector3(houseX(j), u.h + 0.1, houseZ(j) - Math.sign(houseZ(j)) * (u.d / 2));
      const mid = attach.clone().lerp(roof, 0.5); mid.y -= 0.45;
      const dropMat = flowMaterial(C.ok, 1.4, 4);
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(attach, mid, roof), 24, 0.035, 5), dropMat));
      const ripples = [0, 1, 2, 3].map(() => {
        const m = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.set(houseX(j), 0.07, houseZ(j)); m.userData.age = 9; s.add(m); return m;
      });
      this.pickables.push(u.body);
      this.houses.push({ g, u, halo, beacon, column, dropMat, ripples, color, target: color.clone(),
                         jitter: 0, frozen: false, hover: 0, roof, wobble: 0, label: new THREE.Vector3(houseX(j), u.h + 2.2, houseZ(j)) });
    }

    // sparks pool (loose connection) and the "missing energy" leak at the transformer
    this.sparks = this.particles(s, 500, 0xf08a00, 0.14);
    this.leak = this.particles(s, 400, 0xe2552b, 0.2);
    this.leakRate = 0;
  }

  // the end of the street: a mosque with a square Kairouan-style minaret, olive and palm
  // trees around the plots, and an engraved plaque on the plinth
  decorate(s) {
    const white = new THREE.MeshStandardMaterial({ color: 0xf7f3ec, roughness: 0.92 });
    const shade = new THREE.MeshStandardMaterial({ color: 0xebe4d8, roughness: 0.95 });
    const blue = new THREE.MeshStandardMaterial({ color: C.door, roughness: 0.5 });
    const bins = new Map();
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1);
    const add = (geo, mat, x, y, z, ry = 0, rx = 0) => {
      const g = (geo.index ? geo.toNonIndexed() : geo.clone());
      g.deleteAttribute("uv"); if (!g.attributes.normal) g.computeVertexNormals();
      M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, 0, "YXZ")), S1); g.applyMatrix4(M);
      if (!bins.has(mat)) bins.set(mat, []); bins.get(mat).push(g);
    };
    // mosque hall, dome, arcade and minaret
    add(new THREE.BoxGeometry(7.5, 3.4, 9), white, 35.5, 1.7, -1);
    add(new THREE.BoxGeometry(7.9, 0.3, 9.4), shade, 35.5, 3.55, -1);
    add(new THREE.SphereGeometry(2.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), white, 35.5, 3.7, -1);
    add(new THREE.CylinderGeometry(0.06, 0.06, 1, 8), shade, 35.5, 6.4, -1);
    const doorShape = new THREE.Shape(); doorShape.moveTo(-0.55, 0); doorShape.lineTo(-0.55, 1.7); doorShape.absarc(0, 1.7, 0.55, Math.PI, 0, true); doorShape.lineTo(0.55, 0);
    const doorGeo = new THREE.ShapeGeometry(doorShape, 16);
    for (let k = -1; k <= 1; k++) add(doorGeo, blue, 31.73, 0, -1 + k * 2.6, -Math.PI / 2);
    const mx = 38.4, mz = 3.4;
    add(new THREE.BoxGeometry(2.2, 8.5, 2.2), white, mx, 4.25, mz);
    add(new THREE.BoxGeometry(1.7, 2.2, 1.7), white, mx, 9.6, mz);
    add(new THREE.BoxGeometry(2.4, 0.25, 2.4), shade, mx, 8.6, mz);
    add(new THREE.SphereGeometry(0.75, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), white, mx, 10.7, mz);
    for (const [dx, dz] of [[1.11, 0], [-1.11, 0], [0, 1.11], [0, -1.11]])
      add(new THREE.BoxGeometry(dx ? 0.06 : 0.45, 1.1, dz ? 0.06 : 0.45), blue, mx + dx, 6.6, mz + dz);
    // trees: olive (silver-green, round) and palm (tall, fronds)
    const bark = new THREE.MeshStandardMaterial({ color: 0x8a6c4f, roughness: 1 });
    const olive = new THREE.MeshStandardMaterial({ color: 0x8c9a62, roughness: 0.9, flatShading: true });
    const frond = new THREE.MeshStandardMaterial({ color: 0x6d8a3e, roughness: 0.85, flatShading: true, side: THREE.DoubleSide });
    const rnd = k => { const x = Math.sin(k * 91.7) * 43758.5; return x - Math.floor(x); };
    const oliveTree = (x, z, k) => {
      const sc = 0.8 + rnd(k) * 0.5;
      add(new THREE.CylinderGeometry(0.12 * sc, 0.2 * sc, 1.3 * sc, 7), bark, x, 0.65 * sc, z);
      for (let b = 0; b < 3; b++)
        add(new THREE.IcosahedronGeometry((0.75 + rnd(k + b) * 0.4) * sc, 0), olive,
            x + (rnd(k + b * 3) - 0.5) * 0.9 * sc, (1.55 + rnd(k + b * 5) * 0.4) * sc, z + (rnd(k + b * 7) - 0.5) * 0.9 * sc, rnd(k + b) * 3);
    };
    const palm = (x, z, k) => {
      let px = x, py = 0;
      for (let seg = 0; seg < 6; seg++) { add(new THREE.CylinderGeometry(0.14, 0.18, 1.05, 7), bark, px, py + 0.52, z); px += 0.06; py += 1.0; }
      const leafGeo = new THREE.ConeGeometry(0.32, 2.8, 4, 1); leafGeo.rotateX(Math.PI / 2); leafGeo.translate(0, 0, 1.35); leafGeo.scale(1, 0.25, 1);
      for (let f = 0; f < 9; f++) add(leafGeo, frond, px, py + 0.1, z, (f / 9) * Math.PI * 2 + k, 0.35 + (f % 3) * 0.12);
    };
    let k = 1;
    for (let x = -42; x <= 30; x += 6.3) { oliveTree(x + rnd(k) * 2, -16.5 + rnd(k + 1), k); oliveTree(x + 2 + rnd(k + 2) * 2, 16.5 - rnd(k + 3), k + 9); k += 13; }
    palm(-40.5, -4.2, 0.3); palm(-40.8, 4.6, 1.1); palm(30.8, -8.5, 2.2); palm(31.2, 8.6, 0.7);
    for (const [mat, geos] of bins) {
      const m = new THREE.Mesh(mergeGeometries(geos), mat);
      m.castShadow = m.receiveShadow = true; s.add(m);
    }
    // engraved plaque on the plinth front
    const cv = document.createElement("canvas"); cv.width = 2048; cv.height = 96;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const draw = () => {
      const g = cv.getContext("2d"); g.fillStyle = "#cdbd9f"; g.fillRect(0, 0, 2048, 96);
      g.fillStyle = "#6f5f45"; g.font = "600 34px Bricolage, sans-serif"; g.textBaseline = "middle";
      g.fillText("Feeder F-014, Sfax.  24 homes, 1 transformer, one reading per second.", 40, 50);
      g.textAlign = "right"; g.fillText("NABDH scale model", 2008, 50); tex.needsUpdate = true;
    };
    draw(); document.fonts?.ready.then(draw);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(84, 84 * 96 / 2048), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    plaque.position.set(-3, -1.25, 20.02); s.add(plaque);
    // theft: energy streaming from the house back toward the transformer
    this.theft = this.particles(s, 600, 0xe2552b, 0.18);
  }

  particles(scene, n, color, size) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3).fill(-999);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.95, depthWrite: false }));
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
    this.studioLight(s, 0.5);
    s.fog = new THREE.FogExp2(0xe3e6e6, 0.0035);
    s.add(skyDome());
    s.add(new THREE.HemisphereLight(0xffffff, 0xcbb894, 1.3));
    const key = new THREE.DirectionalLight(0xfff3e2, 1.8); key.position.set(-20, 40, 30); s.add(key);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), groundMaterial());
    sea.rotation.x = -Math.PI / 2; sea.position.y = -0.4; s.add(sea); this.seaMat = sea.material;
    sea.material.uniforms.uBase.value = new THREE.Color(0xc7d8e4);
    const K = 9, toXZ = (lon, lat) => new THREE.Vector2((lon - 9.6) * K, -(lat - 34.0) * K);
    const outline = [[8.6, 36.95], [9.2, 37.25], [9.87, 37.33], [10.25, 37.15], [10.35, 36.9], [11.05, 37.08], [10.95, 36.75],
      [10.55, 36.42], [10.5, 36.15], [10.64, 35.83], [10.95, 35.65], [11.06, 35.4], [11.13, 35.2], [10.8, 34.85],
      [10.6, 34.5], [10.2, 34.25], [10.05, 33.95], [10.4, 33.65], [10.9, 33.6], [11.15, 33.3], [11.56, 33.17],
      [11.5, 32.4], [10.3, 31.7], [10.2, 30.9], [9.5, 30.23], [9.05, 31.4], [9.0, 32.1], [8.3, 32.6], [7.55, 33.2],
      [7.8, 33.9], [8.25, 34.6], [8.3, 35.1], [8.4, 35.7], [8.3, 36.3], [8.45, 36.75]];
    const shape = new THREE.Shape(outline.map(([a, b]) => { const v = toXZ(a, b); return new THREE.Vector2(v.x, -v.y); }));
    const land = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 3 }),
      new THREE.MeshStandardMaterial({ color: 0xeadfcb, roughness: 0.95 }));
    land.rotation.x = -Math.PI / 2; s.add(land);
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline.map(([a, b]) => { const v = toXZ(a, b); return new THREE.Vector3(v.x, 1.5, v.y); })),
      new THREE.LineBasicMaterial({ color: 0x2b2f3a, transparent: true, opacity: 0.6 }));
    s.add(edge);
    const cities = [["Bizerte", 9.87, 37.27], ["Tunis", 10.18, 36.8], ["Sousse", 10.64, 35.83], ["Sfax", 10.76, 34.74], ["Gabès", 10.1, 33.88]];
    this.cities = cities.map(([name, lon, lat]) => {
      const p = toXZ(lon, lat);
      const pos = new THREE.Vector3(p.x, 1.5, p.y);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 3, 20), new THREE.MeshStandardMaterial({ color: C.ok, roughness: 0.5 }));
      tower.position.copy(pos).add(new THREE.Vector3(0, 1.5, 0)); s.add(tower);
      const halo = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.8, 72), new THREE.MeshBasicMaterial({ color: C.ok, transparent: true, opacity: 0.8,
        depthWrite: false, side: THREE.DoubleSide }));
      halo.rotation.x = -Math.PI / 2; halo.position.copy(pos).add(new THREE.Vector3(0, 0.05, 0)); s.add(halo);
      const ripples = [0, 1, 2].map(() => { const m = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ color: C.ok, transparent: true, opacity: 0,
        depthWrite: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.copy(pos); m.userData.age = 9; s.add(m); return m; });
      return { name, pos, tower, halo, ripples, color: new THREE.Color(C.ok), target: new THREE.Color(C.ok), label: pos.clone().add(new THREE.Vector3(0, 4.3, 0)) };
    });
    // heartbeat-sharing links between neighbouring cities
    this.linkMats = [];
    for (let k = 0; k < this.cities.length - 1; k++) {
      const a = this.cities[k].pos, b = this.cities[k + 1].pos;
      const mid = a.clone().lerp(b, 0.5); mid.y += 5;
      const mat = flowMaterial(0x5b4bc4, 0.7, 6); this.linkMats.push(mat);
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 40, 0.09, 6), mat));
    }
    // the shared synchronous grid continues west, into Algeria and on to Europe
    const westMat = flowMaterial(0x5b4bc4, 0.5, 10); this.linkMats.push(westMat);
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
    this.gtao.scene = this.renderPass.scene;
    if (view === "street") { this.camera.position.set(30, 30, 56); this.controls.target.set(1, 0, 0); this.controls.maxDistance = 110; }
    else { this.camera.position.set(-38, 62, 46); this.controls.target.set(0, 0, 6); this.controls.maxDistance = 160; }
    this.tween = null;
  }
  setHouse(j, colorHex, { alarm = false, frozen = false, checking = false, verdict = "NORMAL" } = {}) {
    const h = this.houses[j];
    h.target.set(colorHex); h.frozen = frozen; h.alarm = alarm; h.checking = checking;
    if (h.verdict !== verdict) { h.verdict = verdict; h.since = this.time; }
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
  setDim(x) { this.dim = x; }
  flyTo(j) {
    if (this.view !== "street") return;
    const x = houseX(j), z = houseZ(j);
    this.tweenTo(new THREE.Vector3(x + 9, 12, z + Math.sign(z) * 20), new THREE.Vector3(x, 1.5, z), 1.3);
    this.controls.autoRotate = false;
  }
  overview() {
    if (this.view === "street") this.tweenTo(new THREE.Vector3(30, 30, 56), new THREE.Vector3(1, 0, 0), 1.4);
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

  // what each verdict looks like on the model (only after NABDH has decided)
  ghosts(h, n, color) {
    if (!h.ghosts) {
      const edges = new THREE.EdgesGeometry(h.u.body.geometry);
      h.ghosts = [0, 1, 2].map(() => {
        const m = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
        m.position.copy(h.u.body.position); h.g.add(m); return m;
      });
    }
    h.ghosts.forEach((m, i) => { m.visible = i < n; m.material.color.set(color); });
    return h.ghosts;
  }
  effects(h, t, dt) {
    const v = h.verdict, age = t - (h.since || 0), body = h.u.body;
    body.position.x = 0;
    // replay: echoes of the house trailing behind it, like copies from the past
    if (v === "REPLAY") {
      this.ghosts(h, 3, 0xd7263d).forEach((m, i) => {
        const ph = (t * 0.5 + i / 3) % 1;
        m.position.set(-ph * 3.2, body.position.y + ph * 0.6, 0); m.material.opacity = 0.95 * (1 - ph) * Math.min(1, age);
      });
    } else if (v === "DRIFT") {                     // drift: a faint copy floating above, where the sensor thinks it is
      const [m] = this.ghosts(h, 1, 0xd98e04);
      m.position.set(0, body.position.y + 0.7 + 0.15 * Math.sin(t * 2), 0); m.material.opacity = 0.9 * Math.min(1, age);
    } else if (h.ghosts) h.ghosts.forEach(m => (m.visible = false));
    // fake data: the house glitches
    if (v === "FABRICATED" && Math.random() < 0.18) {
      body.position.x = (Math.random() - 0.5) * 0.22;
      h.u.wall.emissive.setHex(Math.random() < 0.5 ? 0xd7263d : 0x000000).multiplyScalar(0.5);
    }
    // frozen: the house goes cold grey
    h.coldK = (h.coldK || 0) + ((v === "STUCK" ? 1 : 0) - (h.coldK || 0)) * 0.05;
    h.u.wall.color.setHex(C.plaster).lerp(this.cold ||= new THREE.Color(0xaab4c3), h.coldK);
    // theft: energy streams from the house to the transformer
    if (v === "BIAS" && Math.random() < 0.6) {
      const p = this.theft, i = p.next = (p.next + 1) % p.n;
      p.pos.set([h.roof.x, h.roof.y + 0.3, h.roof.z * 0.7], i * 3);
      const dx = -36 - h.roof.x;
      p.vel.set([dx / 2.6, 1.2 + Math.random() * 0.6, -h.roof.z * 0.25], i * 3); p.life[i] = 1;
    }
  }

  // opening shot: the camera descends onto the street
  intro() {
    if (reduced) return;
    this.camera.position.set(-95, 110, 150); this.controls.target.set(10, 0, 0);
    this.tweenTo(new THREE.Vector3(30, 30, 56), new THREE.Vector3(1, 0, 0), 4.2);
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
      h.halo.material.opacity = h.frozen ? 0.3 : (h.alarm ? 0.9 : 0.35) + 0.15 * Math.abs(pulse) + (h.checking ? 0.4 * (0.5 + 0.5 * Math.sin(t * 9)) : 0);
      h.beacon.visible = h.alarm;
      h.beacon.scale.setScalar(1.2 + 0.4 * Math.sin(t * 6));
      const col = h.column.material.uniforms; col.uTime.value = t; col.uOn.value += ((h.alarm ? 1 : 0) - col.uOn.value) * 0.06;
      h.column.visible = col.uOn.value > 0.01;               // never pay for an invisible column
      if (h.alarm || h.hover) h.u.wall.emissive.copy(h.color).multiplyScalar(h.alarm ? 0.2 + 0.06 * Math.sin(t * 4) : 0.06); else h.u.wall.emissive.setHex(0x000000);
      this.effects(h, t, dt);
      for (const r of h.ripples) {
        const a = r.userData.age += dt * 0.9; r.visible = a <= 1; if (a > 1) continue;
        r.scale.setScalar(2.7 + a * 1.6 * r.userData.k); r.material.opacity = (1 - a) ** 2 * 0.7; r.material.color.copy(h.color);
      }
    }
    for (const c of this.cities || []) {
      c.color.lerp(c.target, 0.08); c.tower.material.color.copy(c.color); c.halo.material.color.copy(c.color);
      for (const r of c.ripples) { const a = r.userData.age += dt * 0.7; r.visible = a <= 1; if (a > 1) continue; r.scale.setScalar(1.8 + a * 7); r.material.opacity = (1 - a) ** 2; r.material.color.copy(c.color); }
    }
    for (const m of this.linkMats) m.uniforms.uTime.value = t;
    if (this.seaMat) { this.seaMat.uniforms.uTime.value = t; this.seaMat.uniforms.uWave.value = this.groundMat.uniforms.uWave.value; }
    if (this.leakRate > 0.15 && Math.random() < Math.min(1, this.leakRate)) this.emit(this.leak, new THREE.Vector3(-36, 4.3, 0), 1.2, 2.2, 2);
    this.stepParticles(this.sparks, dt, 9); this.stepParticles(this.leak, dt, -0.6);
    if (this.theft) this.stepParticles(this.theft, dt * 0.5, 1.2);
    // keep the tilt-shift focus band on whatever the camera looks at
    const fy = this.controls.target.clone().project(this.camera).y * 0.5 + 0.5;
    this.focusY += (Math.min(0.85, Math.max(0.15, fy)) - this.focusY) * 0.1;
    if (this.vTilt) this.vTilt.uniforms.r.value = this.focusY;
    this.composer.render();
  }
}
