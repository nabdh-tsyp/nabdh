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
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { HorizontalTiltShiftShader } from "three/addons/shaders/HorizontalTiltShiftShader.js";
import { VerticalTiltShiftShader } from "three/addons/shaders/VerticalTiltShiftShader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { N, PV_HOUSES } from "./sim.js";
import { loadMaterials, loadSky, makeHouse, streetProps, animateLife, addLaundry, mosque, Bins, ROAD_HALF, houseX } from "./world.js";
export { houseX };

const C = {
  plaster: 0xf6f2ea, plasterShade: 0xe9e2d6, door: 0x1f5fbf, glass: 0x2b3d5c,
  ground: 0xe2cfa9, road: 0xb8ad9c, metal: 0x8b8f99, ok: 0x1f5fbf, ink: 0x2b2f3a,
};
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

function waveMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uWave: { value: -1 }, uWaveColor: { value: new THREE.Color(0x5b4bc4) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uWave; uniform vec3 uWaveColor; varying vec3 vW;
      void main(){ if (uWave < 0.0) discard; float r = abs((vW.x + 140.0) - uWave); float a = exp(-r * r / 14.0) * 0.55;
        if (a < 0.01) discard; gl_FragColor = vec4(uWaveColor, a); }`,
  });
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.hq = /[?#&]hq\b/.test(location.href);            // ?hq: locked maximum quality, for recording
    this.quality = 2; this.dpr = Math.min(devicePixelRatio * (this.hq ? 1.5 : 1), this.hq ? 2 : 1.5);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.toneMapping = THREE.AgXToneMapping;            // the photographic response used in architectural visualisation
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;                  // the street is static: redraw the sun's shadow map now and then, not every frame
    this.shadowTick = 0;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1200);
    this.clock = new THREE.Clock();
    this.time = 0;
    this.buildStreet();
    this.buildTunisia();
    loadSky(this.renderer, [[this.street, 0.45, true], [this.tunisia, 0.6, false]]);
    this.view = "street";
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.06, minDistance: 16, maxDistance: 110,
      maxPolarAngle: 1.38, minPolarAngle: 0.25, enablePan: false, autoRotate: !reduced, autoRotateSpeed: 0.25 });
    this.camera.position.set(46, 15, 15); this.controls.target.set(-2, 1.5, -1);
    // 8-bit buffers; edges are smoothed by an SMAA pass (MSAA here was 3x slower on integrated GPUs)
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
    this.composer.addPass(new SMAAPass(1, 1));
    this.focusY = 0.5;
    this.ray = new THREE.Raycaster();
    this.tween = null; this.shake = 0;
    this.resize(); addEventListener("resize", () => this.resize());
  }

  // automatic quality for whatever PC the demo runs on: 2 = full, 1 = lighter, 0 = lightest
  setQuality(q) {
    this.quality = q;
    this.dpr = q === 2 ? Math.min(devicePixelRatio * (this.hq ? 1.5 : 1), this.hq ? 2 : 1.5) : 1;
    this.renderer.setPixelRatio(this.dpr);
    // shadows and contact shading stay on at every level: without them the white houses read as flat grey boxes
    this.gtao.updateGtaoMaterial({ samples: q === 2 ? 8 : 4 });
    this.hTilt.enabled = this.vTilt.enabled = false;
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
    s.background = new THREE.Color(0xcfd9e1);
    s.fog = new THREE.Fog(0xdbe4ea, 120, 320);
    s.add(new THREE.HemisphereLight(0xeef3ff, 0xb9a585, 0.35));
    const sun = new THREE.DirectionalLight(0xfff2dc, 4.2);
    sun.position.set(-30, 40, 22); sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 42, bottom: -42, far: 190 });
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025; s.add(sun);
    const M = this.M = loadMaterials(this.renderer);
    const bins = new Bins();

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), M.sand);
    M.sand.map.repeat.set(520 / 7, 520 / 7); M.sand.normalMap.repeat.copy(M.sand.map.repeat);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    // a transparent layer that only shows the grid-event wave rolling across the town
    this.groundMat = waveMaterial();
    const wave = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), this.groundMat);
    wave.rotation.x = -Math.PI / 2; wave.position.y = 0.2; s.add(wave);
    this.life = streetProps(s, M, bins);

    // transformer: where the street's power comes from, and where the energy balance is checked
    const tx = this.transformer = new THREE.Group();
    // a concrete transformer kiosk with steel doors, as utilities build them in town
    const kiosk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 2.6), M.concrete); kiosk.position.y = 1.4; kiosk.castShadow = kiosk.receiveShadow = true; tx.add(kiosk);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 3.0), M.coping); roof.position.y = 2.89; roof.castShadow = true; tx.add(roof);
    for (const dx of [-0.8, 0.8]) { const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.1, 0.06), M.steel); door.position.set(dx, 1.15, 1.31); tx.add(door); }
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.02), new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.6 })); plate.position.set(0, 2.25, 1.35); tx.add(plate);
    this.txLight = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10), new THREE.MeshBasicMaterial({ color: 0x1f5fbf }));
    this.txLight.position.y = 3.3; tx.add(this.txLight);
    tx.position.set(-38, 0, -6); s.add(tx);
    this.txLabel = new THREE.Vector3(-38, 5.6, -6);

    // concrete poles on the north pavement and the low-voltage cable between them
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xb4ada2, roughness: 0.9 });
    const PZ = -(ROAD_HALF + 0.45);
    const pts = [new THREE.Vector3(-38, 3.3, -6), new THREE.Vector3(-35, 4.9, PZ)];
    for (let x = -32; x <= 32; x += 8) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 6, 8), poleMat);
      pole.position.set(x, 3, PZ); pole.castShadow = true; s.add(pole);
      pts.push(new THREE.Vector3(x - 4, 5.2, PZ), new THREE.Vector3(x, 5.75, PZ));
    }
    this.cableCurve = new THREE.CatmullRomCurve3(pts);
    this.cableMat = flowMaterial(C.ok, 0.9, 26);
    s.add(new THREE.Mesh(new THREE.TubeGeometry(this.cableCurve, 500, 0.045, 6), this.cableMat));

    this.houses = []; this.pickables = [];
    this.rippleGeo = new THREE.RingGeometry(0.965, 1.0, 72);
    const cableAt = x => { let best = null, bd = 1e9; for (let k = 0; k <= 400; k++) { const p = this.cableCurve.getPointAt(k / 400); const d = Math.abs(p.x - x); if (d < bd) { bd = d; best = p; } } return best.clone(); };
    for (let j = 0; j < N; j++) {
      const u = makeHouse(j, M, bins);
      const g = new THREE.Group(); g.add(u.body); s.add(g); s.add(u.led);
      const cloth = addLaundry(s, M, u);
      const color = new THREE.Color(C.ok);
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.93, 72), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2; halo.position.copy(u.ringAt).setY(0.17); s.add(halo);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), new THREE.MeshBasicMaterial({ color }));
      beacon.position.set(u.cx, u.h + 1.3, u.cz); s.add(beacon);
      const rad = Math.max(u.w, u.d) * 0.62;
      const column = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad + 0.2, 14, 32, 1, true),
        new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { uColor: { value: color.clone() }, uOn: { value: 0 }, uTime: { value: 0 } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
          fragmentShader: `uniform vec3 uColor; uniform float uOn, uTime; varying vec2 vUv;
            void main(){ float a = pow(1.0 - vUv.y, 3.0) * uOn * (0.28 + 0.07 * sin(uTime * 4.0));
              gl_FragColor = vec4(uColor, a); }` }));
      column.position.set(u.cx, 7, u.cz); s.add(column);
      // the home's own service wire from the street cable down to its meter
      const attach = cableAt(u.meterPos.x), meter = u.meterPos.clone().add(new THREE.Vector3(0, 0.3, 0));
      const mid = attach.clone().lerp(meter, 0.5); mid.y -= 0.5;
      const dropMat = flowMaterial(C.ok, 1.4, 4);
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(attach, mid, meter), 24, 0.025, 5), dropMat));
      const ripples = [0, 1, 2, 3].map(() => {
        const m = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.copy(u.ringAt).setY(0.18); m.userData.age = 9; s.add(m); return m;
      });
      this.pickables.push(u.body);
      this.houses.push({ g, u, halo, beacon, column, dropMat, ripples, color, target: color.clone(), cloth,
                         frozen: false, hover: 0, roof: meter, wobble: 0, label: u.label });
    }

    this.palms = [];
    this.minaret = mosque(bins, M);
    bins.flush(s);

    // sparks (loose connection) and the "missing energy" leak at the transformer
    this.sparks = this.particles(s, 500, 0xf08a00, 0.14);
    this.leak = this.particles(s, 400, 0xe2552b, 0.2);
    this.theft = this.particles(s, 600, 0xe2552b, 0.16);
    this.leakRate = 0;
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
    if (view === "street") { this.camera.position.set(46, 15, 15); this.controls.target.set(-2, 1.5, -1); this.controls.maxDistance = 110; }
    else { this.camera.position.set(-38, 62, 46); this.controls.target.set(0, 0, 6); this.controls.maxDistance = 160; }
    this.tween = null;
  }
  setHouse(j, colorHex, { alarm = false, frozen = false, checking = false, verdict = "NORMAL" } = {}) {
    const h = this.houses[j];
    h.target.set(colorHex); h.frozen = frozen; h.alarm = alarm; h.checking = checking;
    if (h.verdict !== verdict) { h.verdict = verdict; h.since = this.time; }
    h.column.material.uniforms.uColor.value.set(colorHex);
  }
  // the moment NABDH names a problem: three wide rings burst from the house
  stamp(j) {
    const h = this.houses[j];
    h.ripples.slice(0, 3).forEach((r, i) => { r.userData.age = -i * 0.18; r.userData.k = 5; });
    h.stampT = this.time;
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
    const u = this.houses[j].u, x = u.cx, z = u.cz, s = -u.side;
    this.tweenTo(new THREE.Vector3(x + 7, 8.5, z + s * (u.d / 2 + 14)), new THREE.Vector3(x, 2, z), 1.4);
    this.controls.autoRotate = false;
  }
  overview() {
    if (this.view === "street") this.tweenTo(new THREE.Vector3(46, 15, 15), new THREE.Vector3(-2, 1.5, -1), 1.4);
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
    h.u.wall.color.copy(h.u.tint).lerp(this.cold ||= new THREE.Color(0xaab4c3), h.coldK);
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
    this.tweenTo(new THREE.Vector3(46, 15, 15), new THREE.Vector3(-2, 1.5, -1), 4.2);
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()); this.time += dt;
    if (this.shadowTick-- <= 0) { this.renderer.shadowMap.needsUpdate = true; this.shadowTick = 30; }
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
      h.halo.material.color.copy(h.color); h.beacon.material.color.copy(h.color); h.u.led.material.color.copy(h.color);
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
        const a = r.userData.age += dt * (r.userData.k > 2 ? 0.55 : 0.9); r.visible = a >= 0 && a <= 1; if (a > 1 || a < 0) continue;
        r.scale.setScalar(0.95 + a * 1.5 * r.userData.k); r.material.opacity = (1 - a) ** 2 * 0.8; r.material.color.copy(h.color);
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
    if (this.life) animateLife(this.life, this.palms, this.houses, t, dt);
    // keep the tilt-shift focus band on whatever the camera looks at
    const fy = this.controls.target.clone().project(this.camera).y * 0.5 + 0.5;
    this.focusY += (Math.min(0.85, Math.max(0.15, fy)) - this.focusY) * 0.1;
    if (this.vTilt) this.vTilt.uniforms.r.value = this.focusY;
    this.composer.render();
  }
}
