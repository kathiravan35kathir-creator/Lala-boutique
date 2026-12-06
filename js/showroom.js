// Lala Boutique — procedural 3D boutique (three.js).
// Layout (entrance → back):  billing counter (right) → sales tables on both sides,
// each with a saleswoman in a kurti and dupatta standing between the table and the wall racks.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;

// ---------- store plan (metres) ----------
const HALL = { xMin: -5, xMax: 5, zMin: -13, zMax: 12.6, h: 4.2, cofferH: 4.55, cofferX: 1.5 };
// BytBeta tower: across the road but well off to one side, so it is not in view when you step out of the shop
const BYTBETA_X = -27;
const TABLE = { w: 2.0, d: 0.85, h: 0.76 };
const BILL = { x: 3.25, z: 5.6, w: 2.5, h: 0.92, d: 0.7 };
// Six sections in three facing pairs down the hall.
const SALES = [ // side -1 = left wall, +1 = right wall
  { id: 'croptops', label: 'Crop Tops', side: -1, z: 2.0, look: 'croptop' },
  { id: 'anarkali', label: 'Anarkali Suits', side: 1, z: 2.0, look: 'anarkali' },
  { id: 'sarees', label: 'Sarees', side: -1, z: -2.2, look: 'saree' },
  { id: 'shortkurtis', label: 'Short Kurtis', side: 1, z: -2.2, look: 'kurti' },
  { id: 'kurtisets', label: 'Kurti Sets', side: -1, z: -6.4, look: 'kurtiset' },
  { id: 'pants', label: 'Pants', side: 1, z: -6.4, look: 'pants' },
];
const TABLE_X = 2.35;
// camera stations along the tour (scroll moves between these)
export const STATIONS = [
  { id: 'home', label: 'Entrance', pos: [0, 1.7, 10.2], target: [0, 1.45, -4], orbit: { target: [0, 1.4, 4], az: null } },
  { id: 'billing', label: 'Billing', pos: [-0.55, 1.62, 7.7], target: [3.4, 1.12, 5.3], orbit: { target: [3.2, 1.05, 5.6], az: -Math.PI / 2 } },
  // a sales table: stand in front of it, a little towards the entrance, and face it
  ...SALES.map((t) => ({ id: t.id, label: t.label, pos: [-t.side * 1.0, 1.6, t.z + 2.4], target: [t.side * 3.0, 1.05, t.z], orbit: { target: [t.side * 2.6, 1.0, t.z], az: -t.side * Math.PI / 2 } })),
  { id: 'new', label: 'New Arrivals', pos: [0, 1.65, -8.4], target: [0, 1.9, -13], orbit: { target: [0, 1.6, -11.2], az: 0 } },
];

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// critically-damped follow (Unity's SmoothDamp)
function smoothDamp(cur, target, vel, smoothTime, dt) {
  const omega = 2 / smoothTime, x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * e;
  let out = target + (change + temp) * e;
  if ((target - cur > 0) === (out > target)) { out = target; vel.v = 0; }
  return out;
}

export async function createShowroom(canvas, { onProgress = () => {}, onTour = () => {}, onPick = () => {}, onScreen = () => {} } = {}) {
  // yield a frame so the loader bar can paint (timeout fallback for background tabs)
  const tick = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 60); });
  const isSmall = Math.min(window.innerWidth, window.innerHeight) < 700;
  // Phones and tablets (also in Chrome's "Desktop site" mode, which hides the phone's user agent),
  // and computers with little memory or few cores, get the light version: no glow pass, no shadows,
  // fewer lights and a lower drawing resolution. Everything else gets full quality.
  const touchFirst = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  const weakHw = (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
  const LITE = isSmall || touchFirst || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || !!weakHw;
  const Q = { lite: LITE, pr: Math.min(window.devicePixelRatio, LITE ? 1.25 : 1.75), maxPr: Math.min(window.devicePixelRatio, LITE ? 1.6 : 1.75), minPr: LITE ? 0.7 : 1 };

  // ---------- renderer ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: LITE, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Q.pr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = !LITE;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a0d1a);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
  const camera = new THREE.PerspectiveCamera(50, 2, 0.05, 160);

  const R = rng(20241204);
  const rand = (a, b) => a + (b - a) * R();
  const pickR = (arr) => arr[Math.floor(R() * arr.length)];

  // ---------- texture helpers ----------
  function canvasTex(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = maxAniso;
    return t;
  }
  function marbleBase(g, w, h, base, light, dark, veins, r) {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < (w * h) / 3500; i++) {
      const x = r() * w, y = r() * h, rad = 20 + r() * 140;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() > 0.5 ? light : dark); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.16; g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    g.globalAlpha = 1; g.lineCap = 'round';
    for (let i = 0; i < veins; i++) {
      g.strokeStyle = `rgba(150,118,92,${0.04 + r() * 0.08})`; g.lineWidth = 0.6 + r() * 1.4;
      g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        const nx = x + (r() - 0.5) * 260, ny = y + (r() - 0.3) * 260;
        g.quadraticCurveTo(x + (r() - 0.5) * 160, y + (r() - 0.5) * 160, nx, ny); x = nx; y = ny;
      }
      g.stroke();
    }
  }
  function drawButta(g, x, y, s, color, kind) {
    g.fillStyle = color;
    if (kind === 'dots') { g.beginPath(); g.arc(x, y, s * 0.45, 0, TAU); g.fill(); return; }
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      g.beginPath(); g.ellipse(x + Math.cos(a) * s * 0.6, y + Math.sin(a) * s * 0.6, s * 0.5, s * 0.3, a, 0, TAU); g.fill();
    }
    g.beginPath(); g.arc(x, y, s * 0.3, 0, TAU); g.fill();
  }
  // Fabric: v=0 (canvas bottom) is the hem; zari border along the bottom.
  function fabricTex(o, metal = false) {
    const W = 512, H = 512;
    return canvasTex(W, H, (g) => {
      const base = metal ? '#000' : o.base, gold = metal ? '#fff' : (o.gold || '#d4a64e'), acc = metal ? '#000' : o.accent;
      g.fillStyle = base; g.fillRect(0, 0, W, H);
      if (!metal) for (let x = 0; x < W; x += 2) { g.fillStyle = `rgba(255,255,255,${0.006 + 0.008 * Math.sin(x * 0.7)})`; g.fillRect(x, 0, 1, H); }
      const bh = H * (o.border || 0.16), top = H - bh, step = o.motifStep || 64;
      for (let y = step * 0.5; y < top - 14; y += step) {
        for (let x = (Math.round(y / step) % 2) * step * 0.5; x < W + step; x += step) drawButta(g, x, y, o.motifSize || 7, gold, o.motif);
      }
      g.fillStyle = gold; g.fillRect(0, top, W, bh);
      g.fillStyle = acc; g.fillRect(0, top + bh * 0.1, W, bh * 0.05); g.fillRect(0, top + bh * 0.82, W, bh * 0.05);
      g.fillStyle = gold;
      for (let x = 0; x < W; x += 22) { g.beginPath(); g.moveTo(x, top); g.lineTo(x + 11, top - 17); g.lineTo(x + 22, top); g.fill(); }
      const midY = top + bh * 0.48;
      for (let x = 12; x < W; x += 32) {
        g.fillStyle = acc; g.beginPath(); g.ellipse(x, midY, 9, bh * 0.2, 0, 0, TAU); g.fill();
        g.fillStyle = gold; g.beginPath(); g.ellipse(x, midY, 4, bh * 0.1, 0, 0, TAU); g.fill();
      }
    }, { repeat: [o.repeat || 3, 1], srgb: !metal });
  }
  // Drape (pallu): u along the length, borders on both long edges.
  function drapeTex(o, metal = false) {
    const W = 512, H = 256;
    return canvasTex(W, H, (g) => {
      const base = metal ? '#000' : o.base, gold = metal ? '#fff' : (o.gold || '#d4a64e'), acc = metal ? '#000' : o.accent;
      g.fillStyle = base; g.fillRect(0, 0, W, H);
      const b = H * (o.border || 0.18);
      for (let y = b + 22; y < H - b - 10; y += 40) for (let x = (Math.round(y / 40) % 2) * 32; x < W; x += 64) drawButta(g, x, y, 6, gold, o.motif);
      for (const y0 of [0, H - b]) {
        g.fillStyle = gold; g.fillRect(0, y0, W, b);
        g.fillStyle = acc; g.fillRect(0, y0 + b * 0.42, W, b * 0.16);
      }
    }, { srgb: !metal });
  }
  const zariMat = (tex, metalTex, extra = {}) => new THREE.MeshStandardMaterial({ map: tex, metalnessMap: metalTex, metalness: 0.9, roughness: 0.5, side: THREE.DoubleSide, ...extra });
  const fabricMaterial = (o) => zariMat(fabricTex(o), fabricTex(o, true));
  const drapeMaterial = (o) => zariMat(drapeTex(o), drapeTex(o, true));

  // gold jaali (lattice) — map / emissive / metalness variants
  function jaaliTex(mode, repeat) {
    return canvasTex(256, 256, (g, w) => {
      g.fillStyle = mode === 'map' ? '#ffe7bd' : mode === 'emit' ? '#ffffff' : '#000';
      g.fillRect(0, 0, w, w);
      g.strokeStyle = mode === 'map' ? '#b98a46' : mode === 'emit' ? '#000' : '#fff';
      g.lineWidth = 9;
      const c = 64;
      for (let y = 0; y <= w; y += c) for (let x = 0; x <= w; x += c) { g.beginPath(); g.arc(x, y, c * 0.5 * Math.SQRT2, 0, TAU); g.stroke(); }
      g.lineWidth = 5;
      for (let y = c / 2; y < w; y += c) for (let x = c / 2; x < w; x += c) {
        g.beginPath(); g.moveTo(x, y - 9); g.lineTo(x + 9, y); g.lineTo(x, y + 9); g.lineTo(x - 9, y); g.closePath(); g.stroke();
      }
    }, { repeat, srgb: mode === 'map' });
  }
  const jaaliMat = (repeat, glowK = 1.1) => new THREE.MeshStandardMaterial({
    map: jaaliTex('map', repeat), emissiveMap: jaaliTex('emit', repeat), metalnessMap: jaaliTex('metal', repeat),
    emissive: 0xffd59c, emissiveIntensity: glowK, metalness: 1, roughness: 0.35,
  });

  // ---------- materials ----------
  const wallTex = canvasTex(512, 512, (g, w, h) => marbleBase(g, w, h, '#f6ece0', '#fdf7ee', '#eadbc8', 10, rng(7)), { repeat: [4, 1] });
  const M = {
    wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.6 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xfbf6ef, roughness: 0.8 }),
    lacquer: new THREE.MeshPhysicalMaterial({ color: 0xfbf8f3, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
    maroonLacquer: new THREE.MeshPhysicalMaterial({ color: 0x5a1129, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.22 }),
    maroon: new THREE.MeshStandardMaterial({ color: 0x5e1129, roughness: 0.8, emissive: 0x2a0410, emissiveIntensity: 0.4 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd2a256, metalness: 1, roughness: 0.26 }),
    goldSoft: new THREE.MeshStandardMaterial({ color: 0xc8965a, metalness: 0.85, roughness: 0.38 }),
    black: new THREE.MeshStandardMaterial({ color: 0x141012, roughness: 0.45, metalness: 0.4 }),
    walnut: new THREE.MeshStandardMaterial({ color: 0x4a2a1c, roughness: 0.45 }),
    velvet: new THREE.MeshPhysicalMaterial({ color: 0xa8505f, roughness: 0.75, sheen: 1, sheenColor: new THREE.Color(0xf2a7b4), sheenRoughness: 0.4 }),
    marbleWhite: new THREE.MeshStandardMaterial({ color: 0xf7f0e6, roughness: 0.22 }),
    backlit: new THREE.MeshStandardMaterial({ color: 0xfff3e2, roughness: 0.9, emissive: 0xffe2b8, emissiveIntensity: 0.55 }),
    leaf: new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }),
    pot: new THREE.MeshStandardMaterial({ color: 0xe9dccb, roughness: 0.35 }),
  };
  const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
  const G = { warm: glow(0xffc98a, 3.0), soft: glow(0xffd8a8, 1.8), strip: glow(0xffcf92, 2.4), ring: glow(0xffd394, 4.0) };
  const fabricMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  const PAL = [0x8e1b3a, 0xd4a017, 0x1d7a6a, 0xd94f7c, 0xe07b28, 0x2f6e3b, 0x6a2a7a, 0xc0392b, 0x1f4f8f, 0xf0c05a, 0xb83266, 0x7a1f2f, 0x3e8e7e, 0xe8a0b4, 0xf3e3c6, 0x4b2a6a];

  const world = new THREE.Group(); scene.add(world);
  const add = (m, parent = world) => { parent.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, parent) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m, parent); };
  const dummy = new THREE.Object3D();
  const tmpC = new THREE.Color();
  const clickable = [];
  const tagStation = (obj, id) => obj.traverse((o) => { if (o.isMesh) { o.userData.station = id; clickable.push(o); } });

  onProgress(0.08); await tick();

  // =====================================================================
  // FLOOR — glossy marble tiles with gold aisle inlays
  // =====================================================================
  const FW = HALL.xMax - HALL.xMin, FL = HALL.zMax - HALL.zMin, FZ = (HALL.zMax + HALL.zMin) / 2;
  const floorTex = canvasTex(1024, 2048, (g, w, h) => {
    marbleBase(g, w, h, '#eee2d2', '#f8f1e6', '#dccab4', 120, rng(42));
    const X = (x) => ((x - HALL.xMin) / FW) * w, Z = (z) => ((z - HALL.zMin) / FL) * h;
    g.strokeStyle = 'rgba(140,108,84,0.14)'; g.lineWidth = 1.2;
    for (let z = HALL.zMin; z <= HALL.zMax; z += 1.2) { g.beginPath(); g.moveTo(0, Z(z)); g.lineTo(w, Z(z)); g.stroke(); }
    for (let x = HALL.xMin; x <= HALL.xMax; x += 1.25) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), h); g.stroke(); }
    const line = (x, wd, col) => { g.fillStyle = col; g.fillRect(X(x) - ((wd / FW) * w) / 2, 0, (wd / FW) * w, h); };
    for (const s of [-1, 1]) { line(s * 1.25, 0.03, '#bb8c52'); line(s * 1.33, 0.012, '#bb8c52'); }
    // diamond medallions along the aisle
    for (let z = HALL.zMin + 2.5; z < HALL.zMax - 1; z += 4.8) {
      const cx = X(0), cy = Z(z), rx = (0.42 / FW) * w, ry = (0.42 / FL) * h;
      g.strokeStyle = '#c29a6a'; g.lineWidth = 3;
      g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.stroke();
      g.fillStyle = 'rgba(201,165,136,0.55)';
      g.beginPath(); g.moveTo(cx, cy - ry * 0.9); g.lineTo(cx + rx * 0.55, cy); g.lineTo(cx, cy + ry * 0.9); g.lineTo(cx - rx * 0.55, cy); g.fill();
    }
  });
  const mirror = new Reflector(new THREE.PlaneGeometry(FW, FL), {
    textureWidth: Math.floor(window.innerWidth * 0.55), textureHeight: Math.floor(window.innerHeight * 0.55), color: 0x7d746c, clipBias: 0.003,
  });
  mirror.rotation.x = -Math.PI / 2; mirror.position.set(0, 0, FZ); add(mirror);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FW, FL), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.3, transparent: true, opacity: 0.86 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.003, FZ); floor.receiveShadow = true; add(floor);

  onProgress(0.18); await tick();

  // =====================================================================
  // WALLS, gold jaali frieze, ceiling coffer, track lights, chandelier
  // =====================================================================
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(FL, HALL.h), M.wall);
    w.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; w.position.set(s * HALL.xMax, HALL.h / 2, FZ); w.receiveShadow = true; add(w);
    // backlit gold jaali frieze along the top of the wall
    const fr = new THREE.Mesh(new THREE.PlaneGeometry(FL, 0.78), jaaliMat([FL / 0.8, 1], 0.9));
    fr.rotation.y = w.rotation.y; fr.position.set(s * (HALL.xMax - 0.02), 3.72, FZ); add(fr);
    box(0.05, 0.035, FL, M.gold, s * (HALL.xMax - 0.04), 3.31, FZ);
    box(0.05, 0.035, FL, M.gold, s * (HALL.xMax - 0.04), 4.13, FZ);
    box(0.03, 0.1, FL, M.lacquer, s * (HALL.xMax - 0.015), 0.05, FZ);
  }
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(FW, HALL.cofferH), M.wall);
  backWall.position.set(0, HALL.cofferH / 2, HALL.zMin); add(backWall);
  // =====================================================================
  // ENTRANCE — glass double door, display windows, street outside
  // =====================================================================
  const doorLeaves = []; // { hinge, s }: swing open when someone walks through
  {
    const Z0 = HALL.zMax, T = 0.25, DW = 1.2, DH = 2.75, WX0 = 1.75, WX1 = 4.55, SILL = 0.5, WTOP = 3.0;
    const wallBox = (x0, x1, y0, y1) => { const m = box(x1 - x0, y1 - y0, T, M.wall, (x0 + x1) / 2, (y0 + y1) / 2, Z0 + T / 2); m.receiveShadow = true; return m; };
    wallBox(HALL.xMin, HALL.xMax, WTOP, HALL.cofferH);            // band over everything
    wallBox(-WX0, WX0, DH, WTOP);                                  // door header
    for (const s of [-1, 1]) {
      wallBox(s > 0 ? DW : -WX0, s > 0 ? WX0 : -DW, 0, DH);        // pier between door and window
      wallBox(s > 0 ? WX1 : HALL.xMin, s > 0 ? HALL.xMax : -WX1, 0, WTOP); // outer pier
      wallBox(s > 0 ? WX0 : -WX1, s > 0 ? WX1 : -WX0, 0, SILL);   // under the window
    }
    // gold frames around the openings (inside face)
    const frame = (x0, x1, y0, y1, t = 0.06) => {
      box(x1 - x0 + t * 2, t, 0.05, M.gold, (x0 + x1) / 2, y1 + t / 2, Z0 - 0.02);
      if (y0 > 0.01) box(x1 - x0 + t * 2, t, 0.05, M.gold, (x0 + x1) / 2, y0 - t / 2, Z0 - 0.02);
      for (const x of [x0 - t / 2, x1 + t / 2]) box(t, y1 - y0, 0.05, M.gold, x, (y0 + y1) / 2, Z0 - 0.02);
    };
    frame(-DW, DW, 0, DH, 0.08);
    for (const s of [-1, 1]) frame(s > 0 ? WX0 : -WX1, s > 0 ? WX1 : -WX0, SILL, WTOP);
    // maroon lacquer pilasters with gold flutes beside the door
    for (const s of [-1, 1]) {
      const px = s * (DW + 0.27);
      box(0.4, DH + 0.1, 0.06, M.maroonLacquer, px, (DH + 0.1) / 2, Z0 - 0.03);
      for (let k = -2; k <= 2; k++) box(0.012, DH - 0.2, 0.02, M.gold, px + k * 0.065, DH / 2, Z0 - 0.065);
    }

    // glass
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xeaf2f0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.12, envMapIntensity: 0.5, depthWrite: false });
    // double door: two leaves, slim gold frames, long brass pull handles
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group(); hinge.position.set(s * DW, 0, Z0 + 0.04); add(hinge);
      doorLeaves.push({ hinge, s });
      const leaf = new THREE.Group(); leaf.position.set(-s * DW / 2, 0, 0); hinge.add(leaf);
      box(DW - 0.04, DH - 0.08, 0.012, glass, 0, DH / 2, 0, leaf).renderOrder = 2;
      for (const [w, h, x, y] of [[DW - 0.02, 0.05, 0, DH - 0.045], [DW - 0.02, 0.12, 0, 0.06], [0.04, DH - 0.04, -s * (DW / 2 - 0.02), DH / 2], [0.04, DH - 0.04, s * (DW / 2 - 0.02), DH / 2]])
        box(w, h, 0.04, M.gold, x, y, 0, leaf);
      const hx = -s * (DW / 2 - 0.16);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.1, 16), M.gold); bar.position.set(hx, 1.15, -0.08); leaf.add(bar);
      for (const y of [0.65, 1.65]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.08, 8), M.gold); st.rotation.x = Math.PI / 2; st.position.set(hx, y, -0.04); leaf.add(st); }
    }
    // display windows: glass + gold mullion and transom
    for (const s of [-1, 1]) {
      const cx = s * (WX0 + WX1) / 2, ww = WX1 - WX0;
      box(ww, WTOP - SILL, 0.012, glass, cx, (SILL + WTOP) / 2, Z0 + 0.12).renderOrder = 2;
      box(0.05, WTOP - SILL, 0.05, M.gold, cx, (SILL + WTOP) / 2, Z0 + 0.1);
      box(ww, 0.04, 0.05, M.gold, cx, 2.45, Z0 + 0.1);
      // window display: white plinth, folded silks, a rail of sarees facing the street
      box(ww - 0.3, 0.32, 0.62, M.lacquer, cx, 0.16 + SILL * 0, Z0 - 0.38);
      box(ww - 0.26, 0.02, 0.66, M.gold, cx, 0.33, Z0 - 0.38);
      foldedStack(world, cx - s * 0.95, 0.34, Z0 - 0.38, 6, PAL[(s + 3) % PAL.length]);
      foldedStack(world, cx - s * 0.55, 0.34, Z0 - 0.3, 4, PAL[(s + 7) % PAL.length]);
      for (const x of [cx - 0.75, cx + 0.75]) box(0.025, 1.75, 0.025, M.gold, x + s * 0.2, 0.34 + 0.875, Z0 - 0.4);
      box(1.55, 0.025, 0.025, M.gold, cx + s * 0.2, 2.08, Z0 - 0.4);
      const looks = [['#8e1b3a', '#d9aa55'], ['#1d7a6a', '#e3bf73'], ['#d94f7c', '#f1cf7a'], ['#561a6b', '#d9aa55']];
      for (let k = 0; k < 3; k++) {
        const [base, gold] = looks[(k + (s > 0 ? 1 : 0)) % looks.length];
        const gx = cx + s * 0.2 + (k - 1) * 0.48;
        const hanger = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.005, 6, 16, Math.PI), M.gold); hanger.position.set(gx, 2.04, Z0 - 0.4); add(hanger);
        const drape = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.25, 1, 8), fabricMaterial({ base, accent: '#f3e3c6', gold, border: 0.2, motifStep: 60, motifSize: 6, repeat: 1 }));
        drape.material.side = THREE.DoubleSide;
        const dp = drape.geometry.attributes.position;
        for (let i = 0; i < dp.count; i++) dp.setZ(i, Math.sin((dp.getY(i) + 0.6) * 3) * 0.02 * (dp.getX(i) > 0 ? 1 : -1));
        drape.geometry.computeVertexNormals();
        drape.position.set(gx, 2.0 - 0.63, Z0 - 0.4); drape.castShadow = true; add(drape);
      }
      // warm window spotlight
      const sl = new THREE.SpotLight(0xffe3bd, 14, 4, 0.75, 0.6, 1.5);
      sl.position.set(cx, WTOP - 0.05, Z0 - 0.8); sl.target.position.set(cx, 0.9, Z0 - 0.4); scene.add(sl, sl.target);
    }

    // "Thank you · Visit again" sign above the door (read from inside)
    const signTex = canvasTex(1400, 260, (g, w, h) => {
      g.fillStyle = '#5c1834'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d2a256'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
      g.fillStyle = '#e8c27a'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'italic 600 92px "Playfair Display", Georgia, serif'; g.fillText('Thank You · Visit Again', w / 2, h * 0.4);
      g.font = '600 52px "Nirmala UI", "Latha", sans-serif'; g.fillText('நன்றி · மீண்டும் வருக', w / 2, h * 0.76);
    }, { repeat: [1, 1] });
    signTex.wrapS = signTex.wrapT = THREE.ClampToEdgeWrapping;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.48), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.35 }));
    sign.rotation.y = Math.PI; sign.position.set(0, 3.45, Z0 - 0.02); add(sign);
    box(2.7, 0.03, 0.05, M.gold, 0, 3.71, Z0 - 0.03); box(2.7, 0.03, 0.05, M.gold, 0, 3.19, Z0 - 0.03);

    // mango-leaf thoranam with marigolds across the door
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3f7f2a, roughness: 0.6, side: THREE.DoubleSide });
    const mari = new THREE.MeshStandardMaterial({ color: 0xf29a1b, roughness: 0.8 });
    const leafG = new THREE.ConeGeometry(0.045, 0.26, 4, 1); leafG.rotateX(Math.PI); leafG.scale(1, 1, 0.18); leafG.translate(0, -0.13, 0);
    const mariG = new THREE.IcosahedronGeometry(0.035, 1);
    const span = DW * 2 + 0.6, n = 19;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1), x = -span / 2 + span * t, y = DH + 0.05 - Math.sin(t * Math.PI) * 0.08;
      const lf = new THREE.Mesh(leafG, leafM); lf.position.set(x, y - 0.02, Z0 - 0.09); lf.rotation.z = (t - 0.5) * 0.3; add(lf);
      if (k < n - 1) { const mg = new THREE.Mesh(mariG, mari); mg.position.set(x + span / (n - 1) / 2, y + 0.01, Z0 - 0.1); add(mg); }
    }
    const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(
      Array.from({ length: 9 }, (_, k) => new V3(-span / 2 + span * (k / 8), DH + 0.06 - Math.sin((k / 8) * Math.PI) * 0.08, Z0 - 0.1))), 40, 0.006, 5), mari);
    add(rope);

    // entrance mat
    const matTex = canvasTex(900, 520, (g, w, h) => {
      g.fillStyle = '#6a1f35'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,10,20' : '140,60,80'},0.25)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.strokeStyle = '#d2a256'; g.lineWidth = 10; g.strokeRect(30, 30, w - 60, h - 60);
      g.fillStyle = '#e8c27a'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'italic 700 150px "Playfair Display", Georgia, serif'; g.fillText('Lala', w / 2, h * 0.45);
      g.font = '600 46px Poppins, sans-serif'; g.fillText('W E L C O M E', w / 2, h * 0.76);
    }, { repeat: [1, 1] });
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.04), new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.95 }));
    mat.rotation.x = -Math.PI / 2; mat.position.set(0, 0.008, Z0 - 0.8); mat.receiveShadow = true; add(mat);

    // ---- outside: pavement, threshold step and a sunny street ----
    const paveTex = canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#cfc6b8'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(90,80,70,0.35)'; g.lineWidth = 2;
      for (let x = 0; x <= w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = 0; y <= h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    }, { repeat: [1, 1] });
    const pave = new THREE.Mesh(new THREE.PlaneGeometry(30, 4.5), new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.9 }));
    pave.rotation.x = -Math.PI / 2; pave.position.set(0, -0.12, Z0 + T + 2.25); add(pave);
    box(DW * 2 + 0.3, 0.12, 0.5, M.marbleWhite || M.lacquer, 0, -0.06, Z0 + T + 0.25);
    // a wide road: the About walk stands on it and looks back at the shop
    const road = new THREE.Mesh(new THREE.PlaneGeometry(70, 26), new THREE.MeshStandardMaterial({ color: 0x4a4a4e, roughness: 0.95, emissive: 0x4a4a4e, emissiveIntensity: 0.35 }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, -0.26, Z0 + T + 4.5 + 13); add(road);
    for (let x = -32; x < 33; x += 4.5) box(2.4, 0.01, 0.14, new THREE.MeshBasicMaterial({ color: 0xdcd6c6 }), x, -0.25, Z0 + T + 4.5 + 9.5); // lane dashes
    // painted street backdrop (bright daylight, unlit so it reads as outdoors)
    const streetTex = canvasTex(2048, 820, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h * 0.55); sky.addColorStop(0, '#8fc3ea'); sky.addColorStop(1, '#e8f2f6');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      const rr = rng(7);
      // coconut trees behind
      for (let k = 0; k < 7; k++) {
        const x = rr() * w, base = h * 0.55, top = h * (0.08 + rr() * 0.12);
        g.strokeStyle = '#6d5a43'; g.lineWidth = 10; g.beginPath(); g.moveTo(x, base); g.quadraticCurveTo(x + 30, (base + top) / 2, x + 12, top); g.stroke();
        g.strokeStyle = '#3f7a35'; g.lineWidth = 7;
        for (let f = 0; f < 9; f++) { const a = (f / 9) * TAU; g.beginPath(); g.moveTo(x + 12, top); g.quadraticCurveTo(x + 12 + Math.cos(a) * 60, top - 30, x + 12 + Math.cos(a) * 110, top + 40 + Math.abs(Math.sin(a)) * 30); g.stroke(); }
      }
      // opposite shop buildings
      const fronts = ['#f2d7a6', '#e8b4a0', '#cfe0c3', '#f4e6c8', '#d9c2e0', '#f0c9a0', '#c9dde8'];
      const boards = [['#b8232f', 'TEXTILES'], ['#1d5c8f', 'JEWELLERS'], ['#d48a12', 'SWEETS'], ['#2f6e3b', 'BOOK STALL'], ['#7a1f5c', 'SILKS'], ['#c0392b', 'BANGLES'], ['#1f4f8f', 'FOOTWEAR']];
      let x = -40, k = 0;
      while (x < w) {
        const bw = 260 + rr() * 140, bh = h * (0.4 + rr() * 0.18), y0 = h * 0.72 - bh;
        g.fillStyle = fronts[k % fronts.length]; g.fillRect(x, y0, bw - 6, bh);
        g.fillStyle = 'rgba(70,90,110,0.55)';
        for (let wy = y0 + 22; wy < y0 + bh * 0.5; wy += 58) for (let wx = x + 22; wx < x + bw - 50; wx += 66) g.fillRect(wx, wy, 38, 34);
        const [bc, txt] = boards[k % boards.length];
        g.fillStyle = bc; g.fillRect(x + 14, y0 + bh * 0.56, bw - 34, 52);
        g.fillStyle = '#fff6e0'; g.font = '700 30px Poppins, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(txt, x + bw / 2 - 10, y0 + bh * 0.56 + 27);
        g.fillStyle = 'rgba(40,30,25,0.75)'; g.fillRect(x + 30, y0 + bh * 0.56 + 62, bw - 70, h * 0.72 - (y0 + bh * 0.56 + 62));
        g.fillStyle = 'rgba(255,220,150,0.5)'; g.fillRect(x + 40, y0 + bh * 0.56 + 72, bw - 90, 10);
        x += bw; k++;
      }
      // footpath and road on the far side
      g.fillStyle = '#bdb3a4'; g.fillRect(0, h * 0.72, w, h * 0.06);
      g.fillStyle = '#4a4a4e'; g.fillRect(0, h * 0.78, w, h * 0.22);
      g.fillStyle = '#e9e4d6'; for (let xx = 0; xx < w; xx += 160) g.fillRect(xx, h * 0.89, 90, 8);
    }, { repeat: [1, 1] });
    streetTex.wrapS = streetTex.wrapT = THREE.ClampToEdgeWrapping;
    const SWD = 64, SHT = SWD / 2.5; // painted street across the road, far enough to walk out and turn round
    const street = new THREE.Mesh(new THREE.PlaneGeometry(SWD, SHT), new THREE.MeshBasicMaterial({ map: streetTex, toneMapped: false, color: 0xd8d8d8 }));
    street.rotation.y = Math.PI; street.position.set(0, SHT * 0.22 - 0.1, Z0 + T + 30); add(street);
    // daylight spilling in through the glass
    const day = new THREE.SpotLight(0xf4f6ff, 5, 9, 0.9, 0.8, 1.2);
    day.position.set(0, 2.2, Z0 + 1.6); day.target.position.set(0, 0, Z0 - 3); scene.add(day, day.target);

    // =================================================================
    // SHOP FRONT (seen from the road on the About walk)
    // A two-storey limestone building: black-and-gold shopfront, glowing
    // "Lala Boutique" signboard, canopy, lanterns, planters, balconies.
    // =================================================================
    const ZF = Z0 + T + 0.02;                 // outer face of the front wall
    const FX = 5.8, FTOP = 9.0, PX = 100;     // facade half-width, height, canvas px per metre
    const fx = (x) => (x + FX) * PX, fy = (y) => (FTOP - y) * PX;
    const stone = (g, x0, y0, x1, y1, rr) => {
      g.fillStyle = '#ece2cf'; g.fillRect(fx(x0), fy(y1), (x1 - x0) * PX, (y1 - y0) * PX);
      for (let i = 0; i < (x1 - x0) * (y1 - y0) * 260; i++) { g.fillStyle = `rgba(${rr() < 0.5 ? '120,100,80' : '255,250,240'},${0.05 + rr() * 0.06})`; g.fillRect(fx(x0 + rr() * (x1 - x0)), fy(y0 + rr() * (y1 - y0)), 2, 2); }
      g.strokeStyle = 'rgba(120,96,70,0.28)'; g.lineWidth = 2;
      let row = 0;
      for (let y = y0; y < y1 - 0.01; y += 0.45, row++) {
        g.beginPath(); g.moveTo(fx(x0), fy(y)); g.lineTo(fx(x1), fy(y)); g.stroke();
        for (let x = x0 + (row % 2 ? 0.6 : 0); x < x1; x += 1.2) { g.beginPath(); g.moveTo(fx(x), fy(y)); g.lineTo(fx(x), fy(Math.min(y1, y + 0.45))); g.stroke(); }
      }
    };
    const facadeTex = canvasTex(FX * 2 * PX, FTOP * PX, (g) => {
      const rr = rng(11);
      stone(g, -FX, 0, FX, FTOP, rr);
      // black granite plinth
      g.fillStyle = '#1b1719'; g.fillRect(fx(-FX), fy(0.45), FX * 2 * PX, 0.45 * PX);
      for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(255,255,255,${rr() * 0.12})`; g.fillRect(fx(-FX + rr() * FX * 2), fy(rr() * 0.45), 2, 2); }
      // band between the floors
      g.fillStyle = '#e3d6bf'; g.fillRect(fx(-FX), fy(4.95), FX * 2 * PX, 0.35 * PX);
      // upper floor: three tall arched windows with curtains and a warm glow
      for (const cx of [-3.6, 0, 3.6]) {
        const w = 1.5, yb = 5.35, yt = 7.55, r = w / 2;
        const arch = () => { g.beginPath(); g.moveTo(fx(cx - r), fy(yb)); g.lineTo(fx(cx - r), fy(yt - r)); g.arc(fx(cx), fy(yt - r), r * PX, Math.PI, 0); g.lineTo(fx(cx + r), fy(yb)); g.closePath(); };
        g.save(); g.lineWidth = 26; g.strokeStyle = '#f7f0e2'; arch(); g.stroke(); g.restore();
        g.save(); arch(); g.clip();
        const gl = g.createLinearGradient(0, fy(yt), 0, fy(yb)); gl.addColorStop(0, '#5d7487'); gl.addColorStop(0.45, '#2b3540'); gl.addColorStop(1, '#4a3424');
        g.fillStyle = gl; g.fillRect(fx(cx - r), fy(yt), w * PX, (yt - yb) * PX);
        g.fillStyle = 'rgba(255,214,150,0.35)'; g.fillRect(fx(cx - r), fy(yb + 0.9), w * PX, 0.9 * PX);
        for (const side of [-1, 1]) { // curtains
          const cg = g.createLinearGradient(fx(cx + side * r), 0, fx(cx + side * r * 0.45), 0); cg.addColorStop(0, '#f3e6cf'); cg.addColorStop(1, '#d9c4a2');
          g.fillStyle = cg; g.beginPath(); g.moveTo(fx(cx + side * r), fy(yt - 0.1)); g.quadraticCurveTo(fx(cx + side * r * 0.35), fy(yb + 1.2), fx(cx + side * r * 0.6), fy(yb)); g.lineTo(fx(cx + side * r), fy(yb)); g.fill();
        }
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(fx(cx - r), fy(yt - 0.2)); g.lineTo(fx(cx - r + 0.5), fy(yt - 0.2)); g.lineTo(fx(cx - r), fy(yt - 1.1)); g.fill();
        g.strokeStyle = '#1d1a1a'; g.lineWidth = 7; g.beginPath(); g.moveTo(fx(cx), fy(yb)); g.lineTo(fx(cx), fy(yt)); g.moveTo(fx(cx - r), fy(yt - r)); g.lineTo(fx(cx + r), fy(yt - r)); g.stroke();
        g.restore();
        g.fillStyle = '#f7f0e2'; g.beginPath(); g.moveTo(fx(cx - 0.12), fy(yt + 0.02)); g.lineTo(fx(cx + 0.12), fy(yt + 0.02)); g.lineTo(fx(cx + 0.08), fy(yt + 0.3)); g.lineTo(fx(cx - 0.08), fy(yt + 0.3)); g.fill(); // keystone
      }
      // parapet balusters
      g.fillStyle = '#f4ecdd';
      for (let x = -FX + 0.2; x < FX - 0.1; x += 0.28) { g.beginPath(); g.ellipse(fx(x), fy(8.82), 6, 14, 0, 0, TAU); g.fill(); }
      // shopfront openings (the real door and windows show through)
      const cut = (x0, x1, y0, y1) => g.clearRect(fx(x0), fy(y1), (x1 - x0) * PX, (y1 - y0) * PX);
      cut(-DW, DW, 0, DH);
      for (const sd of [-1, 1]) cut(sd > 0 ? WX0 : -WX1, sd > 0 ? WX1 : -WX0, SILL, WTOP);
    }, { repeat: [1, 1] });
    facadeTex.wrapS = facadeTex.wrapT = THREE.ClampToEdgeWrapping;
    const lit = (map, k = 0.5, extra = {}) => new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: k, roughness: 0.85, ...extra });
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(FX * 2, FTOP), lit(facadeTex, 0.5, { alphaTest: 0.5 }));
    facade.position.set(0, FTOP / 2, ZF); add(facade);

    const F = {
      black: new THREE.MeshStandardMaterial({ color: 0x151214, roughness: 0.3, metalness: 0.5, emissive: 0x151214, emissiveIntensity: 0.4 }),
      cream: new THREE.MeshStandardMaterial({ color: 0xf3ead9, roughness: 0.7, emissive: 0xf3ead9, emissiveIntensity: 0.42 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd2a256, metalness: 1, roughness: 0.28, emissive: 0x7a5420, emissiveIntensity: 0.55 }),
      green: new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.8, emissive: 0x16300f, emissiveIntensity: 0.5 }),
    };
    // black marble shopfront frame with gold edges
    for (const sd of [-1, 1]) box(FX - DW - 0.15, 0.14, 0.08, F.black, sd * (DW + 0.15 + (FX - DW - 0.15) / 2), -0.05, ZF + 0.03); // plinth to the pavement
    for (const sd of [-1, 1]) {
      box(0.62, 4.75, 0.2, F.black, sd * 5.32, 4.75 / 2, ZF + 0.1);                // corner pilaster
      box(0.7, 0.1, 0.24, F.gold, sd * 5.32, 4.78, ZF + 0.12);                      // its gold capital
      box(0.05, 4.6, 0.04, F.gold, sd * 5.32 - sd * 0.33, 2.3, ZF + 0.2);
      box(0.56, 3.0, 0.12, F.black, sd * (WX0 + DW) / 2, 1.5, ZF + 0.06);          // pier between door and window
    }
    const frameOut = (x0, x1, y0, y1) => {
      const t = 0.09, z = ZF + 0.05;
      box(x1 - x0 + 2 * t, t, 0.1, F.black, (x0 + x1) / 2, y1 + t / 2, z);
      if (y0 > 0.01) box(x1 - x0 + 2 * t, t, 0.14, F.black, (x0 + x1) / 2, y0 - t / 2, z);
      for (const x of [x0 - t / 2, x1 + t / 2]) box(t, y1 - y0, 0.1, F.black, x, (y0 + y1) / 2, z);
      box(x1 - x0 + 0.02, 0.02, 0.02, F.gold, (x0 + x1) / 2, y1 + 0.005, z + 0.06);
      for (const x of [x0 - 0.005, x1 + 0.005]) box(0.02, y1 - y0, 0.02, F.gold, x, (y0 + y1) / 2, z + 0.06);
    };
    frameOut(-DW, DW, 0, DH);
    for (const sd of [-1, 1]) frameOut(sd > 0 ? WX0 : -WX1, sd > 0 ? WX1 : -WX0, SILL, WTOP);

    // slim black canopy with a gold edge and glowing downlights
    box(9.9, 0.08, 0.9, F.black, 0, 3.16, ZF + 0.45);
    box(9.9, 0.03, 0.03, F.gold, 0, 3.2, ZF + 0.9);
    for (let x = -4.2; x <= 4.21; x += 1.4) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), G.ring); d.rotation.x = Math.PI / 2; d.position.set(x, 3.115, ZF + 0.5); add(d);
    }
    for (const sd of [-1, 1]) { const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.25, 6), F.gold); rod.position.set(sd * 4.6, 3.75, ZF + 0.48); rod.rotation.x = -0.82; add(rod); }

    // the signboard: deep maroon, gold border, glowing gold "Lala Boutique"
    const signW = 6.6, signH = 1.22, signY = 4.0;
    box(signW + 0.16, signH + 0.16, 0.12, F.gold, 0, signY, ZF + 0.06);
    box(signW, signH, 0.16, new THREE.MeshStandardMaterial({ color: 0x3d0b1f, roughness: 0.4, emissive: 0x2a0613, emissiveIntensity: 0.6 }), 0, signY, ZF + 0.1);
    const boardTex = canvasTex(2048, 380, (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#4a0f27'); bg.addColorStop(1, '#2e0717');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d6a556'; g.lineWidth = 5; g.strokeRect(22, 22, w - 44, h - 44);
      g.lineWidth = 2; g.strokeRect(36, 36, w - 72, h - 72);
      const gold = g.createLinearGradient(0, h * 0.15, 0, h * 0.85); gold.addColorStop(0, '#fbe3a6'); gold.addColorStop(0.5, '#e2b35e'); gold.addColorStop(1, '#b98535');
      g.fillStyle = gold; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'italic 600 210px "Playfair Display", Georgia, serif';
      g.fillText('Lala', w / 2 - 330, h * 0.5);
      g.font = '500 92px Poppins, sans-serif';
      if ('letterSpacing' in g) g.letterSpacing = '30px';
      g.fillText('BOUTIQUE', w / 2 + 300, h * 0.53);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      g.fillRect(w / 2 - 75, h * 0.25, 4, h * 0.5);
      // small lotus marks at both ends
      for (const cx of [150, w - 150]) {
        g.strokeStyle = '#e2b35e'; g.lineWidth = 5;
        for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; g.beginPath(); g.ellipse(cx + Math.cos(a) * 34, h / 2 + Math.sin(a) * 34, 30, 11, a, 0, TAU); g.stroke(); }
        g.beginPath(); g.arc(cx, h / 2, 12, 0, TAU); g.stroke();
      }
    }, { repeat: [1, 1] });
    boardTex.wrapS = boardTex.wrapT = THREE.ClampToEdgeWrapping;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(signW - 0.08, signH - 0.08), new THREE.MeshStandardMaterial({ map: boardTex, emissive: 0xffffff, emissiveMap: boardTex, emissiveIntensity: 0.95, roughness: 0.35 }));
    board.position.set(0, signY, ZF + 0.185); add(board);
    // brass picture lamps over the sign
    for (const x of [-2.4, 0, 2.4]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 6), F.gold); arm.rotation.x = Math.PI / 2; arm.position.set(x, signY + signH / 2 + 0.2, ZF + 0.3); add(arm);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.16, 14), F.gold); shade.position.set(x, signY + signH / 2 + 0.16, ZF + 0.55); shade.rotation.x = 0.5; add(shade);
      const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), G.ring); bulb.position.set(x, signY + signH / 2 + 0.1, ZF + 0.6); bulb.rotation.x = Math.PI / 2 + 0.5; add(bulb);
    }

    // cornices
    box(FX * 2 + 0.1, 0.16, 0.26, F.cream, 0, 4.97, ZF + 0.13);
    box(FX * 2 + 0.1, 0.05, 0.3, F.gold, 0, 4.87, ZF + 0.15);
    box(FX * 2 + 0.3, 0.22, 0.36, F.cream, 0, 8.42, ZF + 0.18);
    box(FX * 2 + 0.3, 0.1, 0.2, F.cream, 0, 9.0, ZF + 0.1);
    // Juliet balconies under the upper windows
    for (const cx of [-3.6, 0, 3.6]) {
      box(1.9, 0.08, 0.36, F.cream, cx, 5.32, ZF + 0.18);
      box(1.8, 0.035, 0.035, F.gold, cx, 5.95, ZF + 0.33);
      box(1.8, 0.03, 0.03, F.black, cx, 5.42, ZF + 0.33);
      for (let k = 0; k <= 12; k++) box(0.02, 0.52, 0.02, F.black, cx - 0.9 + k * 0.15, 5.68, ZF + 0.33);
    }
    // brass lanterns on the piers
    for (const sd of [-1, 1]) {
      const lx = sd * (WX0 + DW) / 2, ly = 2.25, lz = ZF + 0.3;
      box(0.05, 0.05, 0.22, F.black, lx, ly + 0.26, ZF + 0.18);
      box(0.24, 0.04, 0.24, F.black, lx, ly + 0.24, lz);
      box(0.2, 0.03, 0.2, F.black, lx, ly - 0.2, lz);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.16, 4), F.gold); cap.rotation.y = Math.PI / 4; cap.position.set(lx, ly + 0.34, lz); add(cap);
      box(0.15, 0.38, 0.15, G.warm, lx, ly + 0.02, lz);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.02, 0.44, 0.02, F.gold, lx + dx * 0.1, ly + 0.02, lz + dz * 0.1);
    }
    // topiary planters beside the door
    for (const sd of [-1, 1]) {
      const px = sd * (WX0 + DW) / 2, pz = ZF + 0.55;
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.62, 24), F.black); pot.position.set(px, -0.12 + 0.31, pz); add(pot);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.04, 24), F.gold); band.position.set(px, -0.12 + 0.56, pz); add(band);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.5, 6), M.walnut); trunk.position.set(px, 0.65, pz); add(trunk);
      for (const [r, y] of [[0.3, 1.0], [0.22, 1.42]]) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), F.green); b.position.set(px, y, pz); add(b); }
    }
    // maroon carpet runner with gold edges
    const runnerTex = canvasTex(256, 512, (g, w, h) => {
      g.fillStyle = '#6a1530'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#d6a556'; g.fillRect(14, 0, 8, h); g.fillRect(w - 22, 0, 8, h);
    }, { repeat: [1, 1] });
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.6), new THREE.MeshStandardMaterial({ map: runnerTex, roughness: 0.95, emissive: 0xffffff, emissiveMap: runnerTex, emissiveIntensity: 0.3 }));
    runner.rotation.x = -Math.PI / 2; runner.position.set(0, -0.112, Z0 + T + 0.5 + 1.8); add(runner);
    // kerb along the pavement edge
    box(30, 0.16, 0.16, new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.9, emissive: 0xb9b2a6, emissiveIntensity: 0.25 }), 0, -0.18, Z0 + T + 4.5);
    // two black street lamps
    for (const sd of [-1, 1]) {
      const lx = sd * 7.2, lz = Z0 + T + 4.0;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.8, 10), F.black); post.position.set(lx, -0.12 + 1.9, lz); add(post);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.4, 6), F.black); head.position.set(lx, 3.95, lz); add(head);
      const glass2 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.3, 6), G.soft); glass2.position.set(lx, 3.72, lz); add(glass2);
    }

    // neighbouring buildings either side
    const neighbour = (x0, x1, h, wall, trim, label, seed) => {
      const W2 = x1 - x0;
      const tex = canvasTex(Math.round(W2 * 60), Math.round(h * 60), (g, w, hh) => {
        const rr = rng(seed);
        g.fillStyle = wall; g.fillRect(0, 0, w, hh);
        for (let i = 0; i < w * hh * 0.01; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.05})`; g.fillRect(rr() * w, rr() * hh, 3, 3); }
        const m = 60;
        g.fillStyle = trim; g.fillRect(0, hh - 4.6 * m, w, 0.25 * m);
        for (let x = 0.8; x < W2 - 1; x += 2.2) {
          for (const y of [5.6, 7.2]) if (y + 1.1 < h) {
            g.fillStyle = trim; g.fillRect(x * m - 6, hh - (y + 1.1) * m - 6, 1.1 * m + 12, 1.1 * m + 12);
            g.fillStyle = '#3c4650'; g.fillRect(x * m, hh - (y + 1.1) * m, 1.1 * m, 1.1 * m);
            g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x * m, hh - (y + 1.1) * m, 0.4 * m, 1.1 * m);
          }
        }
        g.fillStyle = '#5b5550'; g.fillRect(0.6 * m, hh - 3.1 * m, (W2 - 1.2) * m, 3.1 * m);           // shopfront
        g.fillStyle = 'rgba(255,225,170,0.35)'; g.fillRect(0.9 * m, hh - 2.6 * m, (W2 - 1.8) * m, 2.3 * m);
        g.fillStyle = trim; g.fillRect(0.6 * m, hh - 3.9 * m, (W2 - 1.2) * m, 0.7 * m);
        g.fillStyle = '#fbf3e3'; g.font = `600 ${0.36 * m}px Poppins, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label, (W2 / 2) * m, hh - 3.55 * m);
      }, { repeat: [1, 1] });
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W2, h), lit(tex, 0.42)); m.position.set((x0 + x1) / 2, h / 2 - 0.12, ZF - 0.01); add(m);
    };
    neighbour(-14.8, -FX, 7.6, '#d9c7ad', '#a88f6e', 'FLOWERS', 21);
    neighbour(-26, -14.8, 8.8, '#c9cfd2', '#7d8a92', 'CAFE', 22);
    neighbour(FX, 15.6, 8.2, '#e2cdb9', '#9e7a62', 'OPTICALS', 23);
    neighbour(15.6, 26, 7.2, '#d2d6c8', '#7f8b6e', 'BAKERY', 24);

    // =================================================================
    // BYTBETA SOLUTIONS: a glass corporate tower across the road, off to one side
    // (the company that built this site; the "Powered by" link turns to it)
    // =================================================================
    {
      const ZK = Z0 + T + 25, ZB = ZK + 2.4;   // far kerb, tower front face
      const tw = 14, th = 17.2, pod = 4.6;     // tower width, height, lobby height
      // far pavement + kerb
      const fp = new THREE.Mesh(new THREE.PlaneGeometry(64, 6), new THREE.MeshStandardMaterial({ color: 0xc9c2b6, roughness: 0.9, emissive: 0xc9c2b6, emissiveIntensity: 0.3 }));
      fp.rotation.x = -Math.PI / 2; fp.position.set(0, -0.12, ZK + 3); add(fp);
      box(64, 0.16, 0.16, new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.9, emissive: 0xb9b2a6, emissiveIntensity: 0.25 }), 0, -0.18, ZK);
      // everything below is built round x = 0, then slid sideways to BYTBETA_X
      const firstPart = world.children.length;
      const fp2 = new THREE.Mesh(new THREE.PlaneGeometry(40, 6), fp.material); fp2.rotation.x = -Math.PI / 2; fp2.position.set(0, -0.121, ZK + 3); add(fp2); // pavement past the street's end
      // curtain-wall glass: sky reflection, mullions, floor bands, a few lit offices
      const glassTex = (W, H, seed, deep) => canvasTex(Math.round(W * 48), Math.round(H * 48), (g, w, h) => {
        const rr = rng(seed), m = 48;
        const gr = g.createLinearGradient(0, 0, w * 0.4, h);
        gr.addColorStop(0, deep ? '#5f86ad' : '#9cc7ea'); gr.addColorStop(0.45, deep ? '#2f4f74' : '#4f86b8'); gr.addColorStop(1, deep ? '#1c3350' : '#26496e');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        // soft cloud reflections
        for (let i = 0; i < 9; i++) { const x = rr() * w, y = rr() * h * 0.6, r = 40 + rr() * 120; const c = g.createRadialGradient(x, y, 0, x, y, r); c.addColorStop(0, 'rgba(255,255,255,0.22)'); c.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = c; g.fillRect(x - r, y - r, r * 2, r * 2); }
        // lit offices behind the glass
        for (let y = 0; y < H; y += 3.4) for (let x = 0; x < W; x += 1.4) if (rr() < 0.22) { g.fillStyle = `rgba(255,${235 + rr() * 20},${200 + rr() * 40},${0.25 + rr() * 0.25})`; g.fillRect(x * m + 3, h - (y + 3.0) * m, 1.4 * m - 6, 2.4 * m); }
        // diagonal sheen
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.moveTo(w * 0.15, 0); g.lineTo(w * 0.42, 0); g.lineTo(w * 0.1, h); g.lineTo(-w * 0.17, h); g.fill();
        // mullions + floor spandrels
        g.fillStyle = 'rgba(210,222,232,0.85)';
        for (let x = 0; x <= W + 0.01; x += 1.4) g.fillRect(x * m - 2, 0, 4, h);
        for (let y = 0; y <= H; y += 3.4) { g.fillStyle = 'rgba(28,40,58,0.85)'; g.fillRect(0, h - y * m - 14, w, 14); g.fillStyle = 'rgba(220,230,238,0.9)'; g.fillRect(0, h - y * m - 16, w, 3); }
      });
      const glassMat = (tex, k) => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: k, roughness: 0.25, metalness: 0.2 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.45, metalness: 0.6, emissive: 0x2a313c, emissiveIntensity: 0.5 });
      const lightStone = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.7, emissive: 0xe6e3dc, emissiveIntensity: 0.35 });
      const facade = (W, H, seed, deep, k) => { const t2 = glassTex(W, H, seed, deep); t2.wrapS = t2.wrapT = THREE.ClampToEdgeWrapping; const side = glassMat(glassTex(8, H, seed + 5, true), k * 0.8); return [side, side, steel, steel, side, glassMat(t2, k)]; };
      // main tower (on a slim steel frame) over the lobby
      const TD = 8;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, th - pod, TD), facade(tw, th - pod, 61, false, 0.75));
      tower.position.set(0, pod + (th - pod) / 2 - 0.12, ZB + TD / 2); add(tower);
      box(tw + 0.4, 0.5, TD + 0.4, steel, 0, th - 0.12 + 0.25, ZB + TD / 2);            // roof cap
      box(tw + 0.6, 0.35, TD + 0.6, lightStone, 0, pod - 0.12, ZB + TD / 2);            // band over the lobby
      for (const sx of [-1, 1]) box(0.5, th + 0.4, 0.5, steel, sx * (tw / 2 + 0.05), (th + 0.4) / 2 - 0.12, ZB - 0.05); // corner fins
      // side wings, a little lower and darker
      for (const sx of [Math.sign(BYTBETA_X) || -1]) { // only the outer wing: the inner one would show from the shop door
        const ww = 8.5, wh = 12.2, cx = sx * (tw / 2 + 0.6 + ww / 2);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, 7), facade(ww, wh, 70 + sx, true, 0.62));
        wing.position.set(cx, wh / 2 - 0.12, ZB + 1.2 + 3.5); add(wing);
        box(ww + 0.3, 0.4, 7.3, steel, cx, wh - 0.12 + 0.2, ZB + 1.2 + 3.5);
      }
      // glass lobby: warm, double height, reception desk with the logo
      const lobbyTex = canvasTex(1024, 336, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f6e7cc'); gr.addColorStop(1, '#d9c3a0'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(255,255,255,0.9)'; for (let x = 60; x < w; x += 120) g.fillRect(x, 18, 70, 6);           // ceiling lights
        g.fillStyle = '#e9e2d6'; g.fillRect(0, h * 0.82, w, h * 0.18);                                              // floor
        g.fillStyle = '#2b3442'; g.fillRect(w * 0.36, h * 0.6, w * 0.28, h * 0.24);                                   // reception desk
        g.fillStyle = '#5b8cff'; g.fillRect(w * 0.36, h * 0.6, w * 0.28, 5);
        g.fillStyle = '#e8eefc'; g.font = '600 26px Poppins, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BytBeta Solutions', w / 2, h * 0.72);
        g.fillStyle = 'rgba(60,80,60,0.75)'; for (const x of [0.12, 0.88]) { g.beginPath(); g.ellipse(w * x, h * 0.62, 34, 56, 0, 0, TAU); g.fill(); }        // plants
        g.fillStyle = 'rgba(40,40,50,0.55)'; for (const x of [0.25, 0.72, 0.8]) { g.fillRect(w * x, h * 0.52, 14, h * 0.3); g.beginPath(); g.arc(w * x + 7, h * 0.48, 11, 0, TAU); g.fill(); } // people
        g.fillStyle = 'rgba(200,225,245,0.18)'; g.fillRect(0, 0, w, h);                                              // glass tint
        g.fillStyle = 'rgba(40,48,60,0.9)'; for (let x = 0; x <= w; x += w / 8) g.fillRect(x - 3, 0, 6, h);           // mullions
      });
      lobbyTex.wrapS = lobbyTex.wrapT = THREE.ClampToEdgeWrapping;
      const lobby = new THREE.Mesh(new THREE.PlaneGeometry(tw - 1, pod - 0.35), lit(lobbyTex, 0.8));
      lobby.rotation.y = Math.PI; lobby.position.set(0, (pod - 0.35) / 2 - 0.12, ZB + 0.6); add(lobby);
      box(tw, 0.3, TD - 0.6, lightStone, 0, -0.12 + 0.15, ZB + 0.6 + (TD - 0.6) / 2); // lobby floor slab
      // entrance canopy with downlights
      box(6.4, 0.22, 2.6, steel, 0, 3.4, ZB - 0.7);
      for (let x = -2.6; x <= 2.61; x += 1.3) { const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 12), G.soft); dl.position.set(x, 3.28, ZB - 1.2); add(dl); }
      // the BytBeta logo: the company's own mark (assets/bytbeta/mark.png) + wordmark.
      // Textures are drawn once the picture and the Poppins font have loaded.
      const markImg = new Image(); markImg.src = 'assets/bytbeta/mark.png';
      const brandReady = Promise.all([
        markImg.decode().catch(() => {}),
        document.fonts.load('600 100px "Poppins"').catch(() => {}),
        document.fonts.load('500 40px "Poppins"').catch(() => {}),
      ]);
      const brandTex = (w, h, draw) => {
        const tex = canvasTex(w, h, () => {}); tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        brandReady.then(() => { const g = tex.image.getContext('2d'); g.clearRect(0, 0, w, h); draw(g, w, h); tex.needsUpdate = true; });
        return tex;
      };
      const drawMark = (g, x, y, s) => { if (markImg.naturalWidth) g.drawImage(markImg, x, y, s, s * markImg.naturalHeight / markImg.naturalWidth); };
      const fitFont = (g, text, weight, maxW, maxH) => { let px = maxH; g.font = `${weight} ${px}px Poppins, sans-serif`; const mw = g.measureText(text).width; if (mw > maxW) { px = Math.floor(px * maxW / mw); g.font = `${weight} ${px}px Poppins, sans-serif`; } return px; };
      const brandGrad = (g, x0, x1) => { const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, '#8b2cf5'); gr.addColorStop(0.55, '#4f46e5'); gr.addColorStop(1, '#0ea5e9'); return gr; };
      // flat wordmark for small signs (door canopy, plaza monolith): mark + BYTBETA + SOLUTIONS
      const wordmarkTex = (light) => brandTex(1024, 256, (g, w, h) => {
        drawMark(g, 24, 28, 200);
        g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        fitFont(g, 'BYTBETA', 600, w - 280, 128); g.fillStyle = light ? '#ffffff' : brandGrad(g, 250, w); g.fillText('BYTBETA', 250, h * 0.6);
        g.font = '500 40px Poppins, sans-serif'; if ('letterSpacing' in g) g.letterSpacing = '20px'; g.fillStyle = light ? '#cfe0ff' : '#1e1b4b'; g.fillText('SOLUTIONS', 256, h * 0.86);
      });
      const glowSign = (tex, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
      // solid 3D letters: the cut-out picture stacked into a thick slab, front face in full colour,
      // the depth behind it in darker shades (reads as extruded letters from the road)
      const extrude = (tex, w, h, depth, layers = 22) => {
        const grp = new THREE.Group(), geo = new THREE.PlaneGeometry(w, h);
        for (let i = layers; i >= 1; i--) {
          const k = 0.62 - 0.3 * (i / layers);
          const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.45, color: new THREE.Color(k, k, k * 1.12), toneMapped: false, side: THREE.DoubleSide }));
          m.position.z = -depth * i / layers; grp.add(m);
        }
        grp.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.06, transparent: true, toneMapped: false })));
        grp.rotation.y = Math.PI; return grp;
      };
      // ROOFTOP SIGN, like a big tech campus: the B mark, BYTBETA and SOLUTIONS standing on the roof
      {
        const roof = th - 0.12 + 0.5, zf = ZB - 0.02, D = 0.5;
        const markTex3 = brandTex(512, 512, (g, w) => drawMark(g, 0, (512 - w * markImg.naturalHeight / markImg.naturalWidth) / 2, w));
        const mark3 = extrude(markTex3, 3.5, 3.5, D); mark3.position.set(4.75, roof + 1.85, zf); add(mark3);
        const nameTex = brandTex(2048, 512, (g, w, h) => {
          g.textAlign = 'center'; g.textBaseline = 'middle'; fitFont(g, 'BYTBETA', 600, w - 24, 430);
          g.fillStyle = brandGrad(g, 0, w); g.fillText('BYTBETA', w / 2, h * 0.56);
        });
        const name3 = extrude(nameTex, 9.0, 2.25, D); name3.position.set(-1.75, roof + 0.95 + 1.125, zf); add(name3);
        const subTex = brandTex(2048, 256, (g, w, h) => {
          g.textAlign = 'center'; g.textBaseline = 'middle'; if ('letterSpacing' in g) g.letterSpacing = '64px';
          g.font = '600 150px Poppins, sans-serif'; g.fillStyle = '#1e1b4b'; g.fillText('SOLUTIONS', w / 2 + 32, h * 0.55);
        });
        const sub3 = extrude(subTex, 9.0, 1.125, 0.22, 10); sub3.position.set(-1.75, roof + 0.5, zf); add(sub3);
        // steel frame the letters are bolted to
        for (const x of [-5.6, -2.4, 1.0, 3.6, 6.0]) box(0.12, 3.6, 0.12, steel, x, roof + 1.8, zf + 0.75);
        box(12.6, 0.12, 0.12, steel, -0.1, roof + 2.9, zf + 0.75);
        box(12.6, 0.12, 0.12, steel, -0.1, roof + 0.25, zf + 0.75);
      }
      // a slim glowing brand line along the top of the glass
      box(tw - 0.2, 0.12, 0.06, new THREE.MeshBasicMaterial({ color: 0x6d5cf6, toneMapped: false }), 0, th - 0.55, ZB - 0.05);
      const door = glowSign(wordmarkTex(true), 4.8, 1.2); door.rotation.y = Math.PI; door.position.set(0, 4.05, ZB - 1.92); add(door);
      // plaza: monolith sign, planters, flagpoles
      const mono = box(1.5, 2.6, 0.5, new THREE.MeshStandardMaterial({ color: 0x1d2531, roughness: 0.4, metalness: 0.3, emissive: 0x1d2531, emissiveIntensity: 0.5 }), -5.6, 1.18, ZK + 1.2);
      const monoMark = glowSign(brandTex(256, 256, (g, w) => drawMark(g, 0, 0, w)), 0.9, 0.9); monoMark.rotation.y = Math.PI; monoMark.position.set(-5.6, 1.95, ZK + 0.94); add(monoMark);
      const monoTxt = glowSign(brandTex(512, 128, (g, w, h) => { g.fillStyle = '#ffffff'; g.font = '600 52px Poppins, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BYTBETA', w / 2, h * 0.36); g.font = '400 28px Poppins, sans-serif'; g.fillStyle = '#cfe0ff'; g.fillText('S O L U T I O N S', w / 2, h * 0.8); }), 1.3, 0.33);
      monoTxt.rotation.y = Math.PI; monoTxt.position.set(-5.6, 1.25, ZK + 0.94); add(monoTxt);
      const leaf = new THREE.MeshStandardMaterial({ color: 0x2f6b35, roughness: 0.8, emissive: 0x2f6b35, emissiveIntensity: 0.35 });
      for (const x of [-9.5, -3.6, 3.6, 9.5]) {
        box(1.4, 0.6, 1.0, lightStone, x, 0.18, ZK + 1.4);
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10), leaf); b.position.set(x, 0.95, ZK + 1.4); b.scale.y = 0.8; add(b);
      }
      const flagCols = ['#3b82f6', '#7c3aed', '#0ea5e9'];
      flagCols.forEach((c, i) => {
        const x = 5.2 + i * 1.1;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 6.5, 8), steel); pole.position.set(x, 3.13, ZK + 1.1); add(pole);
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, toneMapped: false }));
        fl.position.set(x - 0.47, 6.0, ZK + 1.1); add(fl);
      });
      for (const o of world.children.slice(firstPart)) o.position.x += BYTBETA_X;
    }

    // sky dome (only seen outside and through the door)
    const skyTex = canvasTex(8, 512, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#5f9bd3'); gr.addColorStop(0.42, '#a9cfee'); gr.addColorStop(0.5, '#e6eff3'); gr.addColorStop(0.53, '#d8d2c6'); gr.addColorStop(1, '#b9b1a3');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, { repeat: [1, 1] });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 24, 16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false }));
    sky.position.set(0, 0, Z0 + 6); sky.renderOrder = -1; add(sky);
  }

  // ceiling: side bays + raised central coffer with backlit jaali panels
  for (const s of [-1, 1]) {
    const w = HALL.xMax - HALL.cofferX;
    const c = new THREE.Mesh(new THREE.PlaneGeometry(w, FL), M.ceiling);
    c.rotation.x = Math.PI / 2; c.position.set(s * (HALL.cofferX + w / 2), HALL.h, FZ); add(c);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(FL, HALL.cofferH - HALL.h + 0.02), M.ceiling);
    f.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; f.position.set(s * HALL.cofferX, (HALL.h + HALL.cofferH) / 2, FZ); add(f);
    box(0.04, 0.025, FL, G.strip, s * (HALL.cofferX - 0.03), HALL.h - 0.02, FZ);
    box(0.05, 0.03, FL, G.warm, s * (HALL.cofferX - 0.05), HALL.cofferH - 0.03, FZ);
    // black track with spot heads (like a real boutique)
    const tx = s * 2.65;
    box(0.045, 0.04, FL - 1, M.black, tx, HALL.h - 0.03, FZ);
    for (let z = HALL.zMin + 1; z < HALL.zMax - 0.5; z += 1.25) {
      const head = new THREE.Group(); head.position.set(tx, HALL.h - 0.06, z); head.rotation.z = s * 0.7; add(head);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), M.black); stem.position.y = 0.0; head.add(stem);
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.15, 16), M.black); can.position.y = -0.09; head.add(can);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 14), G.ring); lens.rotation.x = Math.PI / 2; lens.position.y = -0.167; head.add(lens);
    }
    for (let z = HALL.zMin + 0.8; z < HALL.zMax; z += 1.6) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(0.06, 18), G.ring);
      d.rotation.x = Math.PI / 2; d.position.set(s * 4.0, HALL.h - 0.004, z); add(d);
    }
  }
  const coffer = new THREE.Mesh(new THREE.PlaneGeometry(HALL.cofferX * 2, FL), M.ceiling);
  coffer.rotation.x = Math.PI / 2; coffer.position.set(0, HALL.cofferH, FZ); add(coffer);
  const RINGZ = 3.2;
  const panelMat = jaaliMat([4, 3.4], 1.25);
  for (let z = HALL.zMin + 1.8; z < HALL.zMax - 1; z += 3.1) {
    if (Math.abs(z - RINGZ) < 1.8) continue;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.1), panelMat);
    p.rotation.x = Math.PI / 2; p.position.set(0, HALL.cofferH - 0.01, z); add(p);
    for (const [w, d, x, zz] of [[2.5, 0.04, 0, 1.07], [2.5, 0.04, 0, -1.07], [0.04, 2.18, 1.23, 0], [0.04, 2.18, -1.23, 0]]) box(w, 0.04, d, M.gold, x, HALL.cofferH - 0.03, z + zz);
  }
  // signature ring chandelier
  const chandelier = new THREE.Group(); chandelier.position.set(0, 0, RINGZ); add(chandelier);
  for (const [r, y] of [[1.05, 3.85], [0.78, 3.45], [0.52, 3.1]]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 18, 160), M.gold); t.rotation.x = Math.PI / 2; t.position.y = y; chandelier.add(t);
    const l = new THREE.Mesh(new THREE.TorusGeometry(r, 0.028, 10, 160), G.ring); l.rotation.x = Math.PI / 2; l.position.y = y - 0.04; chandelier.add(l);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.5, len = HALL.cofferH - y;
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), M.gold);
      wire.position.set(Math.cos(a) * r, y + len / 2, Math.sin(a) * r); chandelier.add(wire);
    }
  }

  onProgress(0.3); await tick();

  // =====================================================================
  // LEFT WALL — backlit saree shelving (full length)
  // =====================================================================
  {
    const z0 = 7.9, z1 = HALL.zMin + 0.6, unit = 1.6, depth = 0.46, X = HALL.xMin;
    const levels = [0.5, 0.95, 1.4, 1.85, 2.3, 2.75];
    const units = Math.floor((z0 - z1) / unit);
    const stacks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), fabricMat, units * levels.length * 3 * 6);
    let k = 0;
    for (let u = 0; u < units; u++) {
      const zc = z0 - unit / 2 - u * unit;
      box(0.02, 2.95, unit - 0.04, M.backlit, X + 0.02, 1.6, zc);
      box(depth, 0.42, unit - 0.04, M.lacquer, X + depth / 2, 0.21, zc);
      box(0.015, 0.012, unit - 0.4, M.gold, X + depth + 0.005, 0.3, zc);
      for (const y of levels) {
        box(depth, 0.025, unit - 0.04, M.lacquer, X + depth / 2, y, zc);
        for (let c = 0; c < 3; c++) {
          const sz = zc - unit / 2 + 0.3 + c * 0.5;
          let yy = y + 0.0125;
          const n = Math.floor(rand(3, 7));
          const col = pickR(PAL);
          for (let s = 0; s < n; s++) {
            const th = rand(0.045, 0.06);
            dummy.position.set(X + 0.24 + rand(-0.015, 0.015), yy + th / 2, sz + rand(-0.015, 0.015));
            dummy.rotation.set(0, rand(-0.05, 0.05), 0);
            dummy.scale.set(0.36, th, 0.4);
            dummy.updateMatrix(); stacks.setMatrixAt(k, dummy.matrix);
            stacks.setColorAt(k, tmpC.setHex(R() < 0.45 ? col : pickR(PAL)).offsetHSL(0, 0, rand(-0.05, 0.05)));
            yy += th; k++;
          }
        }
      }
    }
    for (let u = 0; u <= units; u++) box(depth + 0.02, 3.0, 0.035, M.gold, X + depth / 2, 1.5, z0 - u * unit);
    box(depth + 0.04, 0.05, units * unit, M.gold, X + depth / 2, 3.02, z0 - (units * unit) / 2);
    stacks.count = k; stacks.castShadow = true; add(stacks);
  }

  // =====================================================================
  // RIGHT WALL — hanging garment rails with an upper display shelf
  // =====================================================================
  {
    const z0 = 3.5, z1 = HALL.zMin + 0.6, X = HALL.xMax, railY = 1.95;
    const len = z0 - z1, zc = (z0 + z1) / 2;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, len, 10), M.gold);
    rod.rotation.x = Math.PI / 2; rod.position.set(X - 0.42, railY, zc); add(rod);
    for (let z = z0; z >= z1 - 0.01; z -= 1.6) box(0.04, 3.0, 0.04, M.gold, X - 0.42, 1.5, z);
    box(0.44, 0.03, len, M.lacquer, X - 0.22, 2.55, zc);
    box(0.02, 0.012, len, G.soft, X - 0.42, 2.53, zc);
    box(0.02, 2.2, len, M.backlit, X - 0.02, 1.3, zc);
    const gGeo = new THREE.BoxGeometry(1, 1, 1, 1, 4, 1);
    const gp = gGeo.attributes.position;
    for (let i = 0; i < gp.count; i++) { const y = gp.getY(i); gp.setX(i, gp.getX(i) * (1.25 - (y + 0.5) * 0.45)); }
    gGeo.translate(0, -0.5, 0);
    const n = Math.floor(len / 0.075);
    const garments = new THREE.InstancedMesh(gGeo, fabricMat, n);
    for (let i = 0; i < n; i++) {
      const z = z0 - 0.1 - (i * (len - 0.2)) / (n - 1);
      dummy.position.set(X - 0.42, railY - 0.04, z);
      dummy.rotation.set(0, rand(-0.1, 0.1), 0);
      dummy.scale.set(0.5, rand(0.95, 1.55), rand(0.035, 0.06));
      dummy.updateMatrix(); garments.setMatrixAt(i, dummy.matrix);
      garments.setColorAt(i, tmpC.setHex(pickR(PAL)));
    }
    garments.castShadow = true; add(garments);
    const top = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), fabricMat, 80);
    let k = 0;
    for (let z = z0 - 0.4; z > z1 + 0.3 && k < 76; z -= 0.55) {
      let yy = 2.565;
      const hgt = Math.floor(rand(2, 5));
      for (let s = 0; s < hgt; s++, k++) {
        const th = rand(0.05, 0.065);
        dummy.position.set(X - 0.22, yy + th / 2, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(0.34, th, 0.36);
        dummy.updateMatrix(); top.setMatrixAt(k, dummy.matrix); top.setColorAt(k, tmpC.setHex(pickR(PAL))); yy += th;
      }
    }
    top.count = k; add(top);
  }

  onProgress(0.42); await tick();

  // =====================================================================
  // LOGO & BACK WALL (New Arrivals display)
  // =====================================================================
  await document.fonts.load('italic 600 100px "Playfair Display"').catch(() => {});
  await document.fonts.load('500 40px "Poppins"').catch(() => {});
  const drawLogo = (emit) => (g, w, h) => {
    if (emit) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); } else {
      const bg = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w * 0.65);
      bg.addColorStop(0, '#7a1f42'); bg.addColorStop(1, '#4d0f29'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    }
    const gold = g.createLinearGradient(0, h * 0.2, 0, h * 0.8);
    gold.addColorStop(0, emit ? '#c99550' : '#f4d79c'); gold.addColorStop(0.5, emit ? '#a8742f' : '#d6a556'); gold.addColorStop(1, emit ? '#c99550' : '#f0cf8d');
    g.save(); g.translate(w / 2, h * 0.22); g.scale(2.1, 2.1); g.strokeStyle = gold; g.fillStyle = gold; g.lineWidth = 2.2;
    for (let k = 0; k < 8; k++) { g.save(); g.rotate((k * Math.PI) / 4); g.beginPath(); g.moveTo(0, -6); g.bezierCurveTo(9, -14, 6, -24, 0, -32); g.bezierCurveTo(-6, -24, -9, -14, 0, -6); g.stroke(); g.restore(); }
    g.beginPath(); g.arc(0, 0, 5, 0, TAU); g.fill(); g.restore();
    g.fillStyle = gold; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = 'italic 600 230px "Playfair Display", Georgia, serif'; g.fillText('Lala', w / 2, h * 0.73);
    g.font = '500 46px "Poppins", sans-serif'; if ('letterSpacing' in g) g.letterSpacing = '18px'; g.fillText('BOUTIQUE', w / 2 + 9, h * 0.86);
  };
  const logoMat = new THREE.MeshStandardMaterial({ map: canvasTex(1024, 768, drawLogo(false)), emissiveMap: canvasTex(1024, 768, drawLogo(true)), emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.6 });
  function logoPanel(w, h) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), [M.maroon, M.maroon, M.maroon, M.maroon, logoMat, M.maroon]));
    const fw = w + 0.12, fh = h + 0.12;
    for (const [bw, bh, x, y] of [[fw, 0.06, 0, fh / 2], [fw, 0.06, 0, -fh / 2], [0.06, fh, fw / 2, 0], [0.06, fh, -fw / 2, 0]]) {
      box(bw, bh, 0.06, M.gold, x, y, 0.02, g);
      box(bw === fw ? fw - 0.1 : 0.018, bh === fh ? fh - 0.1 : 0.018, 0.02, G.ring, x * 0.94, y * 0.94, 0.055, g);
    }
    return g;
  }
  { // back wall: logo + front-facing New Arrivals rail
    const lg = logoPanel(2.2, 1.65); lg.position.set(0, 3.45, HALL.zMin + 0.1); add(lg);
    for (const s of [-1, 1]) {
      box(0.5, HALL.h, 0.3, M.wall, s * 2.75, HALL.h / 2, HALL.zMin + 0.15);
      box(0.025, HALL.h - 0.4, 0.025, G.soft, s * 2.48, HALL.h / 2, HALL.zMin + 0.31);
    }
    const g = new THREE.Group(); g.position.set(0, 0, HALL.zMin + 0.45); add(g);
    const railY = 2.38, span = 4.2;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, span + 0.2, 12), M.gold);
    rod.rotation.z = Math.PI / 2; rod.position.y = railY; g.add(rod);
    for (const s of [-1, 1]) box(0.03, 0.03, 0.4, M.gold, s * (span / 2 + 0.08), railY, -0.18, g);
    const sh = new THREE.Shape();
    sh.moveTo(-0.08, 0); sh.lineTo(-0.16, -0.03); sh.lineTo(-0.23, -0.16); sh.lineTo(-0.17, -0.2); sh.lineTo(-0.15, -0.42);
    sh.lineTo(-0.3, -1.25); sh.quadraticCurveTo(0, -1.3, 0.3, -1.25); sh.lineTo(0.15, -0.42); sh.lineTo(0.17, -0.2);
    sh.lineTo(0.23, -0.16); sh.lineTo(0.16, -0.03); sh.lineTo(0.08, 0); sh.quadraticCurveTo(0, -0.07, -0.08, 0);
    const dGeo = new THREE.ShapeGeometry(sh, 12);
    const uv = dGeo.attributes.uv, pp = dGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pp.getX(i) + 0.3) / 0.6, (pp.getY(i) + 1.3) / 1.3);
    const looks = [['#0b5e40', '#a81d50'], ['#c2345f', '#5a1129'], ['#e7a523', '#b8235a'], ['#561a6b', '#b22f6b'], ['#1f4f8f', '#d9aa55'], ['#e3809f', '#8c1d47'], ['#8e1b3a', '#f0c05a']];
    looks.forEach(([base, accent], i) => {
      const x = -span / 2 + 0.3 + (i / (looks.length - 1)) * (span - 0.6);
      const d = new THREE.Mesh(dGeo, fabricMaterial({ base, accent, gold: '#d9aa55', border: 0.18, motifStep: 70, motifSize: 7, repeat: 1 }));
      d.position.set(x, railY - 0.1, 0.03 + i * 0.002); g.add(d);
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.005, 6, 16, Math.PI * 1.4), M.gold); hook.position.set(x, railY + 0.005, 0); g.add(hook);
      box(0.36, 0.012, 0.012, M.gold, x, railY - 0.085, 0.03, g);
    });
    box(span, 0.02, 0.02, G.soft, 0, railY + 0.38, 0.1, g);
    tagStation(g, 'new');
  }

  onProgress(0.52); await tick();

  // =====================================================================
  // FURNITURE helpers — vase, plants, chairs, folded stacks
  // =====================================================================
  function vase(parent, x, y, z, s = 1) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.scale.setScalar(s); parent.add(grp);
    const prof = [[0.001, 0], [0.09, 0], [0.12, 0.08], [0.13, 0.17], [0.1, 0.27], [0.055, 0.33], [0.06, 0.38], [0.08, 0.4]].map(([a, b]) => new THREE.Vector2(a, b));
    grp.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 32), M.gold));
    const pink = new THREE.MeshStandardMaterial({ color: 0xe26a92, roughness: 0.6 }), pale = new THREE.MeshStandardMaterial({ color: 0xf6eee6, roughness: 0.6 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f6b2c, roughness: 0.6, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i++) {
      const a = rand(0, TAU), rr = rand(0.02, 0.15), hh = rand(0.45, 0.7);
      const tip = new V3(Math.cos(a) * rr, 0.38 + hh, Math.sin(a) * rr);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, hh, 4), leafMat);
      stem.position.set(tip.x / 2, 0.38 + hh / 2, tip.z / 2); stem.lookAt(tip); stem.rotateX(Math.PI / 2); grp.add(stem);
      for (let p = 0; p < 6; p++) {
        const pm = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8), p % 2 ? pale : pink);
        pm.position.set(tip.x + Math.cos(p) * 0.03, tip.y + rand(-0.01, 0.02), tip.z + Math.sin(p) * 0.03); pm.scale.set(1, 0.6, 1); grp.add(pm);
      }
    }
    return grp;
  }
  const leafGeo = (() => {
    const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(0.15, 0.08, 0.14, 0.34, 0, 0.5); s.bezierCurveTo(-0.14, 0.34, -0.15, 0.08, 0, 0);
    const g = new THREE.ShapeGeometry(s, 8); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setZ(i, y * y * 0.7 + Math.abs(x) * 0.4); }
    g.computeVertexNormals(); return g;
  })();
  function plant(x, z, size = 1, potR = 0.24) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(potR, potR * 0.78, potR * 2, 28), M.pot); p.position.set(x, potR, z); add(p);
    const pr = new THREE.Mesh(new THREE.TorusGeometry(potR, 0.014, 6, 28), M.gold); pr.rotation.x = Math.PI / 2; pr.position.set(x, potR * 2, z); add(pr);
    const n = Math.floor(60 * size);
    const inst = new THREE.InstancedMesh(leafGeo, M.leaf, n);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      dummy.position.set(x + Math.cos(a) * rand(0, 0.1), potR * 2 + rand(0, 0.45) * size, z + Math.sin(a) * rand(0, 0.1));
      dummy.rotation.set(0, 0, 0); dummy.rotateY(-a + Math.PI / 2); dummy.rotateX(-rand(0.25, 1.25));
      const sc = size * rand(0.75, 1.3); dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, tmpC.setHSL(rand(0.24, 0.31), rand(0.45, 0.65), rand(0.18, 0.32)));
    }
    add(inst);
  }
  // channel-tufted velvet chair, facing +z
  const chairGeo = {
    seat: new THREE.BoxGeometry(0.5, 0.11, 0.48), channel: new THREE.CylinderGeometry(0.052, 0.052, 0.5, 14),
    shell: new THREE.BoxGeometry(0.52, 0.54, 0.05), leg: new THREE.CylinderGeometry(0.018, 0.012, 0.43, 8), foot: new THREE.CylinderGeometry(0.014, 0.014, 0.03, 8),
  };
  function chair(parent, x, z, rotY) {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = rotY; parent.add(c);
    const seat = new THREE.Mesh(chairGeo.seat, M.velvet); seat.position.y = 0.48; seat.castShadow = true; c.add(seat);
    const back = new THREE.Group(); back.position.set(0, 0.55, -0.22); back.rotation.x = -0.14; c.add(back);
    for (let i = 0; i < 5; i++) {
      const ch = new THREE.Mesh(chairGeo.channel, M.velvet); ch.position.set(-0.2 + i * 0.1, 0.25, 0); ch.scale.set(1, 1, 0.65); ch.castShadow = true; back.add(ch);
    }
    const sh = new THREE.Mesh(chairGeo.shell, M.velvet); sh.position.set(0, 0.25, -0.04); back.add(sh);
    for (const [lx, lz] of [[-0.2, 0.19], [0.2, 0.19], [-0.2, -0.19], [0.2, -0.19]]) {
      const l = new THREE.Mesh(chairGeo.leg, M.walnut); l.position.set(lx, 0.215, lz); l.rotation.set(lz > 0 ? 0.06 : -0.06, 0, lx > 0 ? -0.05 : 0.05); c.add(l);
      const f = new THREE.Mesh(chairGeo.foot, M.gold); f.position.set(lx * 1.05, 0.015, lz * 1.06); c.add(f);
    }
    return c;
  }
  function foldedStack(parent, x, y, z, n, color, w = 0.32, d = 0.26) {
    let yy = y;
    for (let s = 0; s < n; s++) {
      const th = rand(0.045, 0.058);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, th, d), new THREE.MeshStandardMaterial({ color: s % 2 ? color : pickR(PAL), roughness: 0.75 }));
      m.position.set(x + rand(-0.012, 0.012), yy + th / 2, z); m.rotation.y = rand(-0.05, 0.05); m.castShadow = true; parent.add(m);
      yy += th;
    }
  }
  const LOOKS = {
    saree: { base: '#561a6b', accent: '#b22f6b', gold: '#d9aa55', border: 0.2 },
    lehenga: { base: '#0b5e40', accent: '#a81d50', gold: '#d9a84f', border: 0.26 },
    half: { base: '#e7a523', accent: '#b8235a', gold: '#f1cf7a', border: 0.22 },
    kurti: { base: '#1f4f8f', accent: '#d9aa55', gold: '#e3bf73', border: 0.14, motif: 'dots' },
    croptop: { base: '#c8436e', accent: '#f3d3dc', gold: '#e9c27a', border: 0.12, motif: 'dots' },
    anarkali: { base: '#e8a27f', accent: '#8e1b3a', gold: '#e3bf73', border: 0.24 },
    kurtiset: { base: '#1f6b5a', accent: '#e7a523', gold: '#e3bf73', border: 0.16, motif: 'dots' },
    pants: { base: '#2c3a57', accent: '#c9b28a', gold: '#d9aa55', border: 0.1 },
  };

  // =====================================================================
  // BILLING COUNTER (entrance, right side) + backdrop
  // =====================================================================
  const staffSpots = []; // { parent, x, z, stationId }
  const signTex = (text, w = 512, h = 160) => canvasTex(w, h, (g) => {
    g.fillStyle = '#5a1129'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d6a556'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#efcf8e'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 62px "Poppins", sans-serif'; if ('letterSpacing' in g) g.letterSpacing = '10px';
    g.fillText(text, w / 2 + 5, h / 2 + 4);
  });
  {
    const { w: W, h: H, d: D } = BILL;
    const g = new THREE.Group(); g.position.set(BILL.x, 0, BILL.z); g.rotation.y = -Math.PI / 2; add(g); // front faces the aisle (-x)
    const front = (D - 0.08) / 2;
    const body = box(W, H - 0.06, D - 0.08, M.maroonLacquer, 0, (H - 0.06) / 2, 0, g); body.castShadow = body.receiveShadow = true;
    box(W + 0.02, 0.07, D - 0.06, M.gold, 0, 0.035, 0, g);
    const top = box(W + 0.14, 0.06, D + 0.08, M.marbleWhite, 0, H - 0.03, 0.02, g); top.castShadow = top.receiveShadow = true;
    box(W + 0.15, 0.018, 0.018, M.gold, 0, H - 0.062, D / 2 + 0.07, g);
    box(W, 0.012, 0.012, G.strip, 0, H - 0.085, front + 0.02, g);
    for (let x = -W / 2 + 0.1; x <= W / 2 - 0.09; x += 0.1) box(0.012, H - 0.25, 0.012, M.gold, x, (H - 0.06) / 2 + 0.02, front + 0.006, g);
    const sign = signTex('BILLING');
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.2), new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.45 }));
    plaque.position.set(0, 0.55, front + 0.02); g.add(plaque);
    const tY = H + 0.001;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1418, roughness: 0.4, metalness: 0.3 });
    const screenTex = canvasTex(512, 320, (c) => {
      c.fillStyle = '#fbf5ec'; c.fillRect(0, 0, 512, 320); c.fillStyle = '#5a1129'; c.fillRect(0, 0, 512, 54);
      c.fillStyle = '#f3dba8'; c.font = 'italic 600 34px "Playfair Display", serif'; c.fillText('Lala', 18, 39);
      c.font = '500 18px "Poppins", sans-serif'; c.fillText('BILLING', 400, 35);
      c.fillStyle = '#6b4a52'; c.font = '400 17px "Poppins", sans-serif'; ['Item', 'Qty', 'Amount'].forEach((t, i) => c.fillText(t, [20, 300, 400][i], 86));
      c.fillStyle = '#e8dccd'; for (let r = 0; r < 5; r++) c.fillRect(16, 100 + r * 34, 480, 26);
      c.fillStyle = '#5a1129'; c.fillRect(300, 274, 196, 34);
    });
    const mon = new THREE.Group(); mon.position.set(-0.78, tY, -0.08); mon.rotation.y = Math.PI - 0.45; g.add(mon);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 10), M.gold); neck.position.y = 0.09; mon.add(neck);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.012, 24), M.gold); foot.position.y = 0.006; mon.add(foot);
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.025), dark); scr.position.y = 0.33; scr.castShadow = true; mon.add(scr);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.47, 0.29), new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1.1, 1.1, 1.1) })); face.position.set(0, 0.33, 0.0135); mon.add(face);
    box(0.38, 0.018, 0.13, dark, -0.55, tY + 0.009, -0.24, g).rotation.y = -0.3;
    const pos = new THREE.Group(); pos.position.set(0.95, tY, 0.18); pos.rotation.x = -0.35; g.add(pos);
    const pBody = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.03, 0.17), dark); pBody.position.y = 0.015; pos.add(pBody);
    const pScr = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.05), glow(0x8fd6c8, 0.9)); pScr.rotation.x = -Math.PI / 2; pScr.position.set(0, 0.031, -0.045); pos.add(pScr);
    box(0.16, 0.11, 0.19, new THREE.MeshStandardMaterial({ color: 0xeee6da, roughness: 0.4 }), 0.95, tY + 0.055, -0.16, g).castShadow = true;
    const bagMat = new THREE.MeshStandardMaterial({ color: 0x6a1832, roughness: 0.6 });
    for (const [bx, bz, r] of [[0.45, 0.05, 0.2], [0.68, -0.08, -0.15]]) {
      const bag = box(0.2, 0.26, 0.09, bagMat, bx, tY + 0.13, bz, g); bag.rotation.y = r; bag.castShadow = true;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.005, 6, 16, Math.PI), M.gold); handle.position.set(bx, tY + 0.26, bz); handle.rotation.y = r; g.add(handle);
    }
    vase(g, -1.12, tY, 0.12, 0.42);
    tagStation(g, 'billing');
    staffSpots.push({ parent: g, x: 0, z: -0.78, stationId: 'billing' });
    // backdrop behind the cashier: logo panel on a maroon fluted wall
    const bd = new THREE.Group(); bd.position.set(HALL.xMax - 0.04, 0, BILL.z); bd.rotation.y = -Math.PI / 2; add(bd);
    box(3.2, 3.1, 0.05, M.maroon, 0, 1.55, 0, bd);
    for (let x = -1.5; x <= 1.5; x += 0.12) box(0.02, 3.0, 0.02, M.goldSoft, x, 1.55, 0.035, bd);
    const lp = logoPanel(1.7, 1.27); lp.position.set(0, 2.15, 0.12); bd.add(lp);
    box(3.3, 0.05, 0.1, M.gold, 0, 3.12, 0.04, bd);
  }

  onProgress(0.6); await tick();

  // =====================================================================
  // SALES TABLES with customer chairs — staff stand between table & wall
  // =====================================================================
  for (const t of SALES) {
    const g = new THREE.Group();
    g.position.set(t.side * TABLE_X, 0, t.z);
    g.rotation.y = t.side < 0 ? Math.PI / 2 : -Math.PI / 2; // local +z (customer side) faces the aisle
    add(g);
    const { w, d, h } = TABLE;
    const top = box(w, 0.05, d, M.lacquer, 0, h - 0.025, 0, g); top.castShadow = top.receiveShadow = true;
    const base = box(w - 0.16, h - 0.09, d - 0.16, M.lacquer, 0, (h - 0.09) / 2 + 0.04, 0, g); base.castShadow = true;
    box(w - 0.14, 0.04, d - 0.14, M.gold, 0, 0.02, 0, g);
    box(w + 0.004, 0.012, 0.012, M.gold, 0, h - 0.045, d / 2 + 0.001, g);
    box(w - 0.2, 0.01, 0.01, G.strip, 0, h - 0.075, (d - 0.16) / 2 + 0.012, g);
    for (const cx of [-0.5, 0.5]) chair(g, cx, d / 2 + 0.42, Math.PI);
    const look = LOOKS[t.look];
    const lk = { ...look, motifStep: 60, motifSize: 6, repeat: 2 };
    const opened = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.55), zariMat(fabricTex(lk), fabricTex(lk, true)));
    opened.rotation.x = -Math.PI / 2; opened.rotation.z = 0.06; opened.position.set(-0.25, h + 0.002, 0.1); g.add(opened);
    foldedStack(g, 0.6, h, -0.2, 5, new THREE.Color(look.base).getHex());
    foldedStack(g, 0.8, h, 0.14, 3, new THREE.Color(look.accent).getHex());
    tagStation(g, t.id);
    staffSpots.push({ parent: g, x: 0, z: -1.0, stationId: t.id });
  }

  plant(-1.95, 8.6, 1.5, 0.26);
  plant(1.95, 8.6, 1.5, 0.26);
  plant(-4.3, 9.6, 1.3);
  plant(4.3, 9.6, 1.3);
  plant(-3.6, HALL.zMin + 0.9, 1.1, 0.2);
  plant(3.6, HALL.zMin + 0.9, 1.1, 0.2);

  onProgress(0.7); await tick();

  // =====================================================================
  // STAFF — GLB model dressed in a Lala uniform saree
  // =====================================================================
  const updaters = [];
  const faces = {}; // stationId -> talking / glance state of that saleswoman
  // The shop opens right away; the saleswomen appear as soon as their model has downloaded.
  let markBuilt; const shopBuilt = new Promise((r) => { markBuilt = r; });
  buildStaff().catch((err) => console.warn('Staff model could not be loaded:', err));

  async function buildStaff() {
    // A drop-in model wins: put a fully dressed woman at assets/models/saleswoman.glb
    let url = 'assets/models/Michelle.glb', custom = false;
    try { const r = await fetch('assets/models/saleswoman.glb', { method: 'HEAD' }); if (r.ok) { url = 'assets/models/saleswoman.glb'; custom = true; } } catch { /* default model */ }
    const gltf = await new GLTFLoader().loadAsync(url);
    await shopBuilt; // the rest of the shop (lights, screen, camera) must exist first
    const base = gltf.scene;
    const bones = {};
    let skinned = null;
    base.traverse((o) => {
      if (o.isSkinnedMesh && !skinned) skinned = o;
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
      if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o;
    });
    const tclip = gltf.animations.find((a) => a.name === 'TPose');
    if (tclip) { const mixer = new THREE.AnimationMixer(base); mixer.clipAction(tclip).play(); mixer.update(0); }
    base.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(base, true);
    const sc = 1.72 / (bb.max.y - bb.min.y);
    base.scale.setScalar(sc);
    base.position.set(0, -bb.min.y * sc, 0);
    base.updateMatrixWorld(true);

    // ---- pose: relaxed, hands joined in front ----
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new V3(), vb = new V3();
    function aim(bone, child, dir) {
      if (!bone || !child) return;
      bone.updateMatrixWorld(true);
      bone.getWorldPosition(va); child.getWorldPosition(vb);
      const rot = qa.setFromUnitVectors(vb.sub(va).normalize(), dir.clone().normalize());
      bone.getWorldQuaternion(qb);
      const parentQ = new THREE.Quaternion(); bone.parent.getWorldQuaternion(parentQ);
      bone.quaternion.copy(parentQ.invert().multiply(rot.multiply(qb)));
      bone.updateMatrixWorld(true);
    }
    if (bones.LeftArm) {
      aim(bones.LeftArm, bones.LeftForeArm, new V3(0.18, -0.93, 0.28));
      aim(bones.RightArm, bones.RightForeArm, new V3(-0.18, -0.93, 0.28));
      aim(bones.LeftForeArm, bones.LeftHand, new V3(-0.38, -0.4, 0.83));
      aim(bones.RightForeArm, bones.RightHand, new V3(0.38, -0.4, 0.83));
      for (const n of ['LeftHand', 'RightHand']) {
        const hnd = bones[n]; const child = hnd && hnd.children.find((c) => /Middle1/.test(c.name));
        aim(hnd, child, new V3(n === 'LeftHand' ? -0.4 : 0.4, -0.35, 0.85));
      }
      for (const [n, b] of Object.entries(bones)) if (/Hand(Index|Middle|Ring|Pinky)[123]$/.test(n)) b.rotateX(0.25);
      base.updateMatrixWorld(true);
    }

    // ---- dress the model: kurti, churidar, dupatta, jewellery ----
    const dressing = new THREE.Group();
    if (skinned && bones.Hips && bones.LeftArm && bones.Head) {
      const headPieces = new THREE.Group();
      if (custom) dressAvaturn(base, bones, dressing, headPieces);
      else dressInKurti(skinned, bones, dressing, headPieces);
      bones.Head.attach(headPieces); // clones inherit it through the skeleton
    }

    // ---- one staff member per station ----
    staffSpots.forEach((spot, i) => {
      const person = new THREE.Group();
      person.position.set(spot.x, 0, spot.z);
      spot.parent.add(person);
      const body = i === 0 ? base : cloneSkinned(base);
      person.add(body);
      person.add(i === 0 ? dressing : dressing.clone());
      tagStation(person, spot.stationId);
      const pb = {};
      body.traverse((o) => { if (o.isBone) pb[o.name.replace(/^mixamorig:?/, '')] = o; });
      const head = pb.Head, spine = pb.Spine2;
      const headQ = head && head.quaternion.clone(), spineQ = spine && spine.quaternion.clone();
      const q = new THREE.Quaternion(), hw = new V3(), pq = new THREE.Quaternion(), fwd = new V3(), toCam = new V3();
      const phase = i * 1.3;
      let yaw = 0;
      // face morphs (Avaturn has ARKit blendshapes): blinking and a soft smile; the mouth stays still
      const morphs = [];
      body.traverse((o) => { if (o.morphTargetDictionary && o.morphTargetInfluences) morphs.push(o); });
      const setMorph = (name, v) => { for (const o of morphs) { const k = o.morphTargetDictionary[name]; if (k !== undefined) o.morphTargetInfluences[k] = v; } };
      const face = { talking: false, glanceUntil: 0, glanceAt: null, jaw: 0, nextBlink: 2 + phase, blink: 0 };
      faces[spot.stationId] = face;
      setMorph('mouthSmileLeft', 0.03); setMorph('mouthSmileRight', 0.03);
      updaters.push((t, dt) => {
        if (!morphs.length) return;
        if (t > face.nextBlink) { face.blink = 1; face.nextBlink = t + 2.5 + Math.random() * 3.5; }
        face.blink = Math.max(0, face.blink - dt * 7);
        const b = Math.sin(face.blink * Math.PI);
        setMorph('eyeBlinkLeft', b); setMorph('eyeBlinkRight', b);
      });
      updaters.push((t) => {
        if (spine) spine.quaternion.copy(spineQ).multiply(q.setFromAxisAngle(new V3(1, 0, 0), Math.sin(t * 1.5 + phase) * 0.012));
        if (head) {
          head.getWorldPosition(hw);
          person.getWorldQuaternion(pq);
          fwd.set(0, 0, 1).applyQuaternion(pq);
          if (face.glanceAt && performance.now() < face.glanceUntil) toCam.copy(face.glanceAt).sub(hw);
          else toCam.copy(camera.position).sub(hw);
          // signed angle from the person's forward to the camera (around +y)
          const ang = Math.atan2(fwd.z * toCam.x - fwd.x * toCam.z, fwd.x * toCam.x + fwd.z * toCam.z);
          const want = toCam.length() < 7 ? THREE.MathUtils.clamp(ang, -0.55, 0.55) : 0;
          yaw += (want - yaw) * 0.04;
          head.quaternion.copy(headQ).multiply(q.setFromAxisAngle(new V3(0, 1, 0), yaw * 0.8 + Math.sin(t * 0.45 + phase) * 0.03));
        }
      });
    });
  }

  // =====================================================================
  // Saleswoman uniform: fitted kurti, churidar, net dupatta, gold jewellery
  // The outfit is painted straight onto the body (so it fits like real
  // clothing); only the kurti skirt, dupatta and jewellery are extra meshes.
  // =====================================================================
  // =====================================================================
  // Realistic (Avaturn) saleswoman: repaint her own outfit as a pink
  // polka-dot kurti with cream churidar, and add the kurti's knee-length skirt.
  // =====================================================================
  function dressAvaturn(root, bones, out, headOut) {
    const meshes = {};
    root.traverse((o) => { if (o.isSkinnedMesh) meshes[o.name] = o; });
    const look = Object.values(meshes).find((m) => /look/i.test(m.name));
    const bodyM = meshes.Body_Mesh, headM = meshes.Head_Mesh;
    const shoes = Object.values(meshes).find((m) => /shoes/i.test(m.name));
    if (!look || !look.material.map) return;
    const wp = (b) => b.getWorldPosition(new V3());
    const hips = wp(bones.Hips), lArm = wp(bones.LeftArm), rArm = wp(bones.RightArm), head = wp(bones.Head);
    const lFore = wp(bones.LeftForeArm), rFore = wp(bones.RightForeArm);
    const dirL = lFore.clone().sub(lArm).normalize(), dirR = rFore.clone().sub(rArm).normalize();
    const sample = (mesh, re) => { // world positions + weight on bones matching re
      const g = mesh.geometry, n = g.attributes.position.count, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      const set = new Set(mesh.skeleton.bones.map((b, i) => (re.test(b.name) ? i : -1)).filter((i) => i >= 0));
      const P = new Float32Array(n * 3), W = new Float32Array(n), v = new V3();
      for (let i = 0; i < n; i++) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z;
        for (let k = 0; k < 4; k++) if (set.has(si.getComponent(i, k))) W[i] += sw.getComponent(i, k);
      }
      return { P, W, n };
    };
    const L = sample(look, /(Arm|Hand)/);
    const B = bodyM ? sample(bodyM, /(Arm|Hand|Head|Neck)/) : null;

    // ---- body envelope (outfit + body, arms excluded) ----
    const step = 0.02, bands = [];
    for (let y = 0; y <= lArm.y + 0.15; y += step) bands.push({ rx: 0, zf: -9, zb: 9 });
    const feed = (S, maxW) => { for (let i = 0; i < S.n; i++) { if (S.W[i] > maxW) continue; const x = S.P[i * 3], y = S.P[i * 3 + 1], z = S.P[i * 3 + 2]; const b = bands[Math.round(y / step)]; if (b) { b.rx = Math.max(b.rx, Math.abs(x)); b.zf = Math.max(b.zf, z); b.zb = Math.min(b.zb, z); } } };
    feed(L, 0.3); if (B) feed(B, 0.3);
    let rx = 0, zf = -9, zb = 9;
    for (let i = bands.length - 1; i >= 0; i--) {
      const b = bands[i];
      if (b.rx > 0) { rx = Math.max(rx * 0.995, b.rx); zf = Math.max(zf - 0.0005, b.zf); zb = Math.min(zb + 0.0005, b.zb); }
      b.Rx = rx; b.Zf = zf; b.Zb = zb;
    }
    const env = (y) => { const f = THREE.MathUtils.clamp(y / step, 0, bands.length - 1), i = Math.floor(f), j = Math.min(i + 1, bands.length - 1), k = f - i, A = bands[i], C = bands[j]; return { rx: A.Rx + (C.Rx - A.Rx) * k, zf: A.Zf + (C.Zf - A.Zf) * k, zb: A.Zb + (C.Zb - A.Zb) * k }; };
    const rawBand = (y) => bands[THREE.MathUtils.clamp(Math.round(y / step), 0, bands.length - 1)];
    const waistY = hips.y + 0.05, chestY = (waistY + lArm.y) / 2 + 0.05;
    const cb = rawBand(chestY), cz = (cb.zf + cb.zb) / 2;
    const surfZ = (x, y, front = true) => {
      let best = front ? -9 : 9;
      for (const S of B ? [L, B] : [L]) for (let i = 0; i < S.n; i++) {
        if (S.W[i] > 0.4 || Math.abs(S.P[i * 3] - x) > 0.02 || Math.abs(S.P[i * 3 + 1] - y) > 0.02) continue;
        best = front ? Math.max(best, S.P[i * 3 + 2]) : Math.min(best, S.P[i * 3 + 2]);
      }
      return Math.abs(best) > 8 ? (front ? rawBand(y).zf : rawBand(y).zb) : best;
    };
    // outfit's own sleeve ends, so the sleeve piping sits on the real edge
    let sleeveL = 0, sleeveR = 0;
    for (let i = 0; i < L.n; i++) {
      if (L.W[i] <= 0.4) continue;
      const x = L.P[i * 3], y = L.P[i * 3 + 1], z = L.P[i * 3 + 2];
      const left = x > 0, S = left ? lArm : rArm, D = left ? dirL : dirR;
      const a = new V3(x, y, z).sub(S).dot(D);
      if (left) sleeveL = Math.max(sleeveL, a); else sleeveR = Math.max(sleeveR, a);
    }

    // ---- palette and print: rani-pink cotton kurti with white polka dots, striped hems, cream churidar ----
    const PINK = [214, 30, 78], WHITE = [248, 244, 238], CREAM = [232, 218, 192];
    const DS = 0.028, DR = 0.0034; // polka dot spacing and radius (metres)
    const polka = (s, y) => {
      const row = Math.floor(y / DS), off = (row & 1) * DS * 0.5;
      const ds = ((s + off) % DS + DS) % DS - DS / 2, dy = ((y % DS) + DS) % DS - DS / 2;
      return THREE.MathUtils.clamp((DR - Math.hypot(ds, dy)) / 0.0009 + 0.5, 0, 1);
    };
    const stripes = (s, e, bw) => { // the striped band at the sleeve and hem: white edges, white bias stripes on pink
      if (e < 0.0035 || (e > bw - 0.006 && e < bw - 0.0035)) return 1;
      return ((((s + e) / 0.009) % 1) + 1) % 1 < 0.38 ? 1 : 0;
    };
    const mix = (o, a, b, k) => { for (let c = 0; c < 3; c++) o[c] = a[c] + (b[c] - a[c]) * k; return o; };
    const set = (o, c, k = 1) => { for (let i = 0; i < 3; i++) o[i] = c[i] * k; return o; };
    // the outfit's own neckline, so the piping and the embroidery sit on the real edge
    const NB = 8, NW = 0.01, neckF = new Float32Array(NB).fill(-9);
    for (let i = 0; i < L.n; i++) {
      const x = L.P[i * 3], y = L.P[i * 3 + 1], z = L.P[i * 3 + 2];
      if (L.W[i] > 0.4 || Math.abs(x) >= NB * NW || y < lArm.y - 0.25 || z < cz) continue;
      const k = Math.floor(Math.abs(x) / NW); neckF[k] = Math.max(neckF[k], y);
    }
    for (let k = 1; k < NB; k++) if (neckF[k] < -8) neckF[k] = neckF[k - 1];
    for (let k = NB - 2; k >= 0; k--) if (neckF[k] < -8) neckF[k] = neckF[k + 1];
    const neckTop = Math.min(neckF[0], neckF[1]) - 0.012; // the motif starts just under the front of the neckline
    const kurtiCut = hips.y - 0.1;                          // the outfit is painted as kurti down to here, churidar below
    const top = hips.y - 0.01, knee = 0.47, slitTop = hips.y - 0.11; // the kurti's skirt starts just below the waist
    const pv = new V3(), d3 = new V3();
    function shade(o, x, y, z, aw) {
      if (aw > 0.4) { // short sleeves, finished with the striped band
        const left = x > 0, S = left ? lArm : rArm, D = left ? dirL : dirR, end = left ? sleeveL : sleeveR;
        const along = d3.set(x, y, z).sub(S).dot(D);
        pv.set(x, y, z).sub(S); const rad = pv.sub(D.clone().multiplyScalar(pv.dot(D)));
        const s = Math.atan2(rad.z, rad.y) * 0.05, e = end - along;
        if (e < 0.03) return stripes(s, e, 0.03) ? set(o, WHITE) : set(o, PINK);
        return mix(o, PINK, WHITE, polka(s, along));
      }
      if (y > kurtiCut) {
        const s = Math.atan2(x, z - cz) * 0.15;
        if (z > cz) { // front: thin piping on the neckline and a white thread-work motif down the chest
          const e = neckTop - y, ax = Math.abs(x);
          if (ax < 0.04 && e > 0 && e < 0.13) {
            const v = Math.abs(ax - 0.026 * (1 - e / 0.12)) < 0.0012 && e < 0.12;    // the fine V of the yoke
            const stem = ax < 0.0011 && e > 0.015 && e < 0.12;                       // centre line
            const buds = e > 0.02 && e < 0.1 && Math.hypot(ax - 0.007, ((e + 0.01) % 0.022) - 0.011) < 0.0022; // small buds along it
            const tip = Math.abs(Math.hypot(ax, e - 0.12) - 0.006) < 0.0011;          // a little ring at the point
            if (v || stem || buds || tip) return set(o, WHITE);
          }
        }
        return mix(o, PINK, WHITE, polka(s, y));
      }
      // churidar: cream, gathered into soft folds above the ankles
      const k = y < 0.26 ? 0.9 + 0.1 * Math.sin(y * 420 + Math.sin(Math.atan2(x, z) * 3) * 2) : 0.97 + 0.03 * Math.sin(y * 60);
      return set(o, CREAM, k);
    }
    // rasterise the outfit's triangles into a fresh texture
    {
      const geo = look.geometry, uvA = geo.attributes.uv, index = geo.index.array, Wt = 2048, Ht = 2048;
      const cv = document.createElement('canvas'); cv.width = Wt; cv.height = Ht;
      const cx = cv.getContext('2d'); cx.drawImage(look.material.map.image, 0, 0, Wt, Ht);
      const img = cx.getImageData(0, 0, Wt, Ht), px = img.data, done = new Uint8Array(Wt * Ht), col = [0, 0, 0];
      for (let t = 0; t < index.length; t += 3) {
        const a = index[t], b = index[t + 1], c = index[t + 2];
        const ax = uvA.getX(a) * Wt, ay = uvA.getY(a) * Ht, bx = uvA.getX(b) * Wt, by = uvA.getY(b) * Ht, qx = uvA.getX(c) * Wt, qy = uvA.getY(c) * Ht;
        const area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
        if (Math.abs(area) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), x1 = Math.min(Wt - 1, Math.ceil(Math.max(ax, bx, qx)));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by, qy))), y1 = Math.min(Ht - 1, Math.ceil(Math.max(ay, by, qy)));
        for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
          const sx = X + 0.5, sy = Y + 0.5;
          const w0 = ((bx - sx) * (qy - sy) - (by - sy) * (qx - sx)) / area, w1 = ((qx - sx) * (ay - sy) - (qy - sy) * (ax - sx)) / area, w2 = 1 - w0 - w1;
          if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
          const P = L.P;
          shade(col, P[a * 3] * w0 + P[b * 3] * w1 + P[c * 3] * w2, P[a * 3 + 1] * w0 + P[b * 3 + 1] * w1 + P[c * 3 + 1] * w2,
            P[a * 3 + 2] * w0 + P[b * 3 + 2] * w1 + P[c * 3 + 2] * w2, L.W[a] * w0 + L.W[b] * w1 + L.W[c] * w2);
          const p = (Y * Wt + X) * 4; px[p] = col[0]; px[p + 1] = col[1]; px[p + 2] = col[2]; done[Y * Wt + X] = 1;
        }
      }
      for (let it = 0; it < 4; it++) {
        const grow = [];
        for (let Y = 1; Y < Ht - 1; Y++) for (let X = 1; X < Wt - 1; X++) {
          const p = Y * Wt + X; if (done[p]) continue;
          const n = done[p - 1] ? p - 1 : done[p + 1] ? p + 1 : done[p - Wt] ? p - Wt : done[p + Wt] ? p + Wt : -1;
          if (n >= 0) grow.push(p, n);
        }
        for (let i = 0; i < grow.length; i += 2) { const p = grow[i], n = grow[i + 1]; for (let ch = 0; ch < 3; ch++) px[p * 4 + ch] = px[n * 4 + ch]; done[p] = 1; }
      }
      cx.putImageData(img, 0, 0);
      const map = new THREE.CanvasTexture(cv); map.flipY = look.material.map.flipY; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = maxAniso;
      const m = look.material = look.material.clone();
      m.map = map; m.color.set(0xffffff); if (m.normalMap) m.normalScale.set(0.3, 0.3);
      m.roughness = 0.78; m.metalness = 0; m.metalnessMap = null; m.needsUpdate = true;
    }
    if (shoes) { shoes.material = shoes.material.clone(); shoes.material.color.set(0x2e1f1d); shoes.material.roughness = 0.45; }

    // ---- the kurti's skirt: hugs the hips, falls almost straight to the knee, side slits, striped hem ----
    // its own envelope from the hip line down, widened band by band until every body point is inside;
    // a slightly squared (super-elliptic) section follows the hips and thighs without ballooning
    const sk = [], SE = 2.6, se = (c) => Math.sign(c) * Math.pow(Math.abs(c), 2 / SE);
    {
      let rx = 0, zf = -9, zb = 9;
      for (let i = Math.round(top / step); i >= 0; i--) {
        const b = bands[i] || bands[bands.length - 1];
        if (b.rx > 0) { rx = Math.max(rx * 0.996, b.rx); zf = Math.max(zf - 0.0006, b.zf); zb = Math.min(zb + 0.0006, b.zb); }
        sk[i] = { rx, zf, zb };
      }
      const need = new Float32Array(sk.length).fill(1);
      for (const S of B ? [L, B] : [L]) for (let i = 0; i < S.n; i++) {
        if (S.W[i] > 0.3) continue;
        const bi = Math.round(S.P[i * 3 + 1] / step); if (bi < 0 || bi >= sk.length) continue;
        const e = sk[bi], zc = (e.zf + e.zb) / 2, rz = (e.zf - e.zb) / 2 + 0.005, rx = e.rx + 0.005;
        need[bi] = Math.max(need[bi], Math.pow(Math.pow(Math.abs(S.P[i * 3]) / rx, SE) + Math.pow(Math.abs(S.P[i * 3 + 2] - zc) / rz, SE), 1 / SE));
      }
      // ease into any widening (where the thighs part) over the bands above it, so there is no ledge
      for (let i = 1; i < sk.length; i++) need[i] = Math.max(need[i], 1 + (need[i - 1] - 1) * 0.8);
      let f = 1;
      for (let i = sk.length - 1; i >= 0; i--) {
        f = Math.max(f * 0.997, need[i]);
        const e = sk[i], zc = (e.zf + e.zb) / 2, rz = (e.zf - e.zb) / 2;
        e.rx *= f; e.zf = zc + rz * f; e.zb = zc - rz * f;
      }
    }
    const skEnv = (y) => {
      const f = THREE.MathUtils.clamp(y / step, 0, sk.length - 1), i = Math.floor(f), j = Math.min(i + 1, sk.length - 1), k = f - i, A = sk[i], C = sk[j];
      return { rx: A.rx + (C.rx - A.rx) * k, zf: A.zf + (C.zf - A.zf) * k, zb: A.zb + (C.zb - A.zb) * k };
    };
    const skirtH = top - knee;
    const skirtR = (y) => { // a gentle A-line: ease over the hips, a little flare at the hem
      const vv = THREE.MathUtils.clamp((top - y) / skirtH, 0, 1), e = skEnv(Math.min(y, top)), fl = Math.pow(vv, 1.6);
      // the first few centimetres start just inside the bodice, so the two join without a ledge
      const ease = THREE.MathUtils.smoothstep(top - y, 0, 0.07), inset = 0.965 + 0.035 * ease;
      return { Rx: e.rx * inset + (0.006 + 0.03 * fl) * ease, Rz: (e.zf - e.zb) / 2 * inset + (0.007 + 0.022 * fl) * ease, zc: (e.zf + e.zb) / 2, vv };
    };
    const circ = TAU * (skirtR(knee).Rx + skirtR(knee).Rz) / 2, HEM = 0.06;
    const kurtiTex = canvasTex(2048, 1024, (g, w, h) => {
      const mpx = w / circ, mpy = h / skirtH, r = DR * mpx, hb = HEM * mpy;
      g.fillStyle = `rgb(${PINK})`; g.fillRect(0, 0, w, h);
      g.fillStyle = `rgb(${WHITE})`;
      for (let yy = 0; yy < h - hb; yy += DS * mpy) {
        const row = Math.round(yy / (DS * mpy));
        for (let xx = (row & 1) * DS * mpx * 0.5; xx < w; xx += DS * mpx) { g.beginPath(); g.arc(xx, yy, r, 0, TAU); g.fill(); }
      }
      // striped hem: white edge lines with white bias stripes between
      const y0 = h - hb;
      g.fillRect(0, y0, w, 0.0035 * mpy); g.fillRect(0, h - 0.0035 * mpy, w, 0.0035 * mpy);
      g.save(); g.beginPath(); g.rect(0, y0 + 0.006 * mpy, w, hb - 0.0095 * mpy); g.clip();
      g.strokeStyle = `rgb(${WHITE})`; g.lineWidth = 0.0034 * mpx;
      for (let xx = -hb; xx < w + hb; xx += 0.009 * mpx) { g.beginPath(); g.moveTo(xx, y0); g.lineTo(xx + hb, h); g.stroke(); }
      g.restore();
    });
    kurtiTex.wrapT = THREE.ClampToEdgeWrapping;
    const kurtiMat = new THREE.MeshStandardMaterial({ map: kurtiTex, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.45 });
    {
      const rings = 48, radial = 180, posA = [], uvs = [], idx = [], SLIT = 0.05;
      for (let j = 0; j <= rings; j++) {
        const vv0 = j / rings, y = top - skirtH * vv0, { Rx, Rz, zc, vv } = skirtR(y);
        for (let i = 0; i <= radial; i++) {
          const u = i / radial, th = u * TAU;
          const fold = 1 + 0.012 * Math.pow(vv, 1.5) * Math.sin(th * 10 + 1.3);
          posA.push(se(Math.sin(th)) * Rx * fold, y + (j === rings ? 0.002 * Math.sin(th * 7) : 0), zc + se(Math.cos(th)) * Rz * fold);
          uvs.push(u, 1 - vv0);
        }
      }
      for (let j = 0; j < rings; j++) for (let i = 0; i < radial; i++) {
        const y = top - skirtH * ((j + 0.5) / rings), th = ((i + 0.5) / radial) * TAU;
        if (y < slitTop && (Math.abs(th - Math.PI / 2) < SLIT || Math.abs(th - Math.PI * 1.5) < SLIT)) continue;
        const a = j * (radial + 1) + i, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx); g.computeVertexNormals();
      const skirt = new THREE.Mesh(g, kurtiMat); skirt.castShadow = true; skirt.receiveShadow = true; out.add(skirt);
    }

    // ---- face make-over (her own hairstyle, just darker) ----
    if (headM) makeOver(headM, head, Object.values(meshes).filter((m) => /hair/i.test(m.name)));

    // ---- everyday jewellery to go with the kurti: small gold jhumkis and one thin bangle ----
    const goldM = new THREE.MeshStandardMaterial({ color: 0xd8a64e, metalness: 1, roughness: 0.3, envMapIntensity: 1.1 });
    if (headM) {
      const H = sample(headM, /x^/);
      let ex = 0, ey = head.y, ez = head.z;
      for (let i = 0; i < H.n; i++) { // the ear: the widest point of the head at ear height
        const x = Math.abs(H.P[i * 3] - head.x), y = H.P[i * 3 + 1], z = H.P[i * 3 + 2];
        if (y > head.y - 0.02 && y < head.y + 0.1 && x > ex && Math.abs(z - head.z) < 0.06) { ex = x; ey = y; ez = z; }
      }
      let lx = ex, ly = ey, lz = ez; // the lobe: the lowest point of the ear
      for (let i = 0; i < H.n; i++) {
        const x = Math.abs(H.P[i * 3] - head.x), y = H.P[i * 3 + 1], z = H.P[i * 3 + 2];
        if (x > ex - 0.018 && Math.abs(z - ez) < 0.025 && y < ly && y > ey - 0.07) { lx = x; ly = y; lz = z; }
      }
      for (const sgn of [1, -1]) {
        const j = new THREE.Group();
        j.add(new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 8), goldM));                       // stud
        const bell = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 16, 10, 0, TAU, 0, Math.PI / 2), goldM);
        bell.rotation.x = Math.PI; bell.position.y = -0.008; bell.scale.y = 1.3; j.add(bell);          // small bell
        const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0015, 8, 6), goldM); bead.position.y = -0.019; j.add(bead);
        j.position.set(head.x + sgn * (lx + 0.001), ly - 0.001, lz);
        headOut.add(j);
      }
    }
    { // a thin gold bangle on her right wrist
      const hand = wp(bones.RightHand), dir = hand.clone().sub(rFore).normalize();
      const r = 0.032, bangle = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0018, 8, 40), goldM);
      bangle.position.copy(hand).addScaledVector(dir, -0.035);
      bangle.quaternion.setFromUnitVectors(new V3(0, 0, 1), dir);
      bangle.castShadow = true; out.add(bangle);
    }
  }

  // =====================================================================
  // Make-over for the saleswoman's face: retouched skin and make-up
  // (kajal, winged liner, brows, lipstick), a slimmer V-shaped jaw and
  // glossy black hair.
  // =====================================================================
  function makeOver(headM, head, hairs) {
    const hm = headM.material = headM.material.clone(); // clones made later share this material
    new THREE.TextureLoader().load('assets/models/face-lala.jpg', (t) => {
      t.flipY = hm.map ? hm.map.flipY : false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
      hm.map = t; hm.needsUpdate = true;
    });
    for (const h of hairs) { h.material = h.material.clone(); h.material.color.setRGB(0.2, 0.17, 0.17); h.material.roughness = 0.5; }
    // slimmer cheeks and a V-shaped jaw: pull the lower face in towards the middle
    const g = headM.geometry, pos = g.attributes.position, n = pos.count, v = new V3(), d = new V3();
    const toLocal = new THREE.Matrix3().setFromMatrix4(headM.matrixWorld.clone().invert());
    const S = THREE.MathUtils.smoothstep;
    let noseY = head.y, noseZ = -9;
    for (let i = 0; i < n; i++) { headM.getVertexPosition(i, v).applyMatrix4(headM.matrixWorld); if (v.z > noseZ) { noseZ = v.z; noseY = v.y; } }
    for (let i = 0; i < n; i++) {
      headM.getVertexPosition(i, v).applyMatrix4(headM.matrixWorld);
      const dy = v.y - noseY, ax = Math.abs(v.x - head.x);
      // strongest from the mouth to the jaw line, fading out at the cheekbones and down the neck
      const fy = S(dy, -0.135, -0.085) * (1 - S(dy, -0.015, 0.02));
      const fz = S(v.z, head.z - 0.03, head.z + 0.02); // front of the head only, ears and nape stay
      const k = FACE_SLIM * fy * fz * S(ax, 0.034, 0.06); // lips, teeth and chin stay put
      if (k <= 0) continue;
      d.set(-(v.x - head.x) * k, 0, -0.25 * k * Math.max(0, v.z - head.z)); // narrower and a touch flatter at the cheeks
      d.applyMatrix3(toLocal);
      pos.setXYZ(i, pos.getX(i) + d.x, pos.getY(i) + d.y, pos.getZ(i) + d.z);
    }
    // smaller, finer lips: find the mouth line (the deepest point between the lips) and draw the lips in towards it
    let mouthY = noseY - 0.037, mz = 9;
    for (let i = 0; i < n; i++) {
      headM.getVertexPosition(i, v).applyMatrix4(headM.matrixWorld);
      const dy = v.y - noseY;
      if (Math.abs(v.x - head.x) < 0.004 && dy > -0.06 && dy < -0.02 && v.z > noseZ - 0.04 && v.z < mz) { mz = v.z; mouthY = v.y; }
    }
    for (let i = 0; i < n; i++) {
      headM.getVertexPosition(i, v).applyMatrix4(headM.matrixWorld);
      if (v.z < noseZ - 0.05) continue;
      const ax = Math.abs(v.x - head.x), my = v.y - mouthY;
      const w = (1 - S(ax, 0.018, 0.036)) * (1 - S(Math.abs(my), 0.012, 0.024));
      if (w <= 0) continue;
      d.set(-(v.x - head.x) * LIP_SLIM * w, -my * LIP_THIN * w, 0).applyMatrix3(toLocal);
      pos.setXYZ(i, pos.getX(i) + d.x, pos.getY(i) + d.y, pos.getZ(i) + d.z);
    }
    pos.needsUpdate = true;
  }
  const FACE_SLIM = 0.13, LIP_SLIM = 0.1, LIP_THIN = 0.06;

  function dressInKurti(mesh, bones, out, headOut) {
    const wp = (b) => b.getWorldPosition(new V3());
    const hips = wp(bones.Hips), lArm = wp(bones.LeftArm), rArm = wp(bones.RightArm), head = wp(bones.Head);
    const lFore = wp(bones.LeftForeArm), rFore = wp(bones.RightForeArm);
    const geo = mesh.geometry, count = geo.attributes.position.count;
    const uvA = geo.attributes.uv, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const sk = mesh.skeleton.bones;
    const boneSet = (re) => new Set(sk.map((b, i) => (re.test(b.name) ? i : -1)).filter((i) => i >= 0));
    const armB = boneSet(/(Arm|Hand)/), headB = boneSet(/(Head|Neck)/);
    const P = new Float32Array(count * 3), AW = new Float32Array(count), HW = new Float32Array(count);
    const v = new V3();
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z;
      for (let k = 0; k < 4; k++) {
        const b = si.getComponent(i, k), w = sw.getComponent(i, k);
        if (armB.has(b)) AW[i] += w;
        if (headB.has(b)) HW[i] += w;
      }
    }

    // ---- original texture (for face, hands and hair) ----
    const mat = mesh.material;
    const src = mat.map.image, SW = src.width, SH = src.height;
    const sc0 = document.createElement('canvas'); sc0.width = SW; sc0.height = SH;
    const sx0 = sc0.getContext('2d'); sx0.drawImage(src, 0, 0);
    const SPX = sx0.getImageData(0, 0, SW, SH).data;
    const sample = (u, vv, o) => { // bilinear
      const x = Math.min(SW - 1.001, Math.max(0, u * SW - 0.5)), y = Math.min(SH - 1.001, Math.max(0, vv * SH - 0.5));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
      for (let c = 0; c < 3; c++) {
        const a = SPX[(y0 * SW + x0) * 4 + c], b = SPX[(y0 * SW + x0 + 1) * 4 + c];
        const d = SPX[((y0 + 1) * SW + x0) * 4 + c], e = SPX[((y0 + 1) * SW + x0 + 1) * 4 + c];
        o[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
      }
      return o;
    };
    const isSkin = (c) => c[0] > c[1] && c[1] >= c[2] * 0.92 && c[0] - c[2] > 22 && c[0] < 215 && c[0] > 55;
    const isRed = (c) => c[0] > 120 && c[0] > c[1] * 1.9 && c[0] > c[2] * 1.9;
    // ---- connected pieces of the head (glasses, headphones, hair puffs) ----
    const par = new Int32Array(count).map((_, i) => i);
    const root = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
    { const ix = geo.index.array; for (let t = 0; t < ix.length; t += 3) { const a = root(ix[t]); par[root(ix[t + 1])] = a; par[root(ix[t + 2])] = a; } }
    const comps = new Map();
    for (let i = 0; i < count; i++) {
      const r = root(i);
      let c = comps.get(r);
      if (!c) comps.set(r, (c = { n: 0, hw: 0, min: [9, 9, 9], max: [-9, -9, -9], col: [0, 0, 0], verts: [] }));
      c.n++; c.hw += HW[i]; c.verts.push(i);
      const sc = sample(uvA.getX(i), uvA.getY(i), [0, 0, 0]); c.col[0] += sc[0]; c.col[1] += sc[1]; c.col[2] += sc[2];
      for (let k = 0; k < 3; k++) { c.min[k] = Math.min(c.min[k], P[i * 3 + k]); c.max[k] = Math.max(c.max[k], P[i * 3 + k]); }
    }
    const hidden = new Set(), hairV = new Set();
    let faceC = null;
    for (const c of comps.values()) if (c.hw / c.n > 0.5 && (!faceC || c.n > faceC.n)) faceC = c;
    const FACE = new Uint8Array(count); faceC.verts.forEach((i) => { FACE[i] = 1; });
    const EYE = new Int16Array(count).fill(-1), eyes = [], lids = [];
    for (const c of comps.values()) {
      if (c.hw / c.n < 0.5 || c === faceC) continue;
      const r = c.col[0] / c.n, y0 = c.min[1] - head.y, y1 = c.max[1] - head.y, z1 = c.max[2] - head.z;
      const ax = Math.abs((c.min[0] + c.max[0]) / 2 - head.x);
      if (ax < 0.02 || ax > 0.075 || z1 < 0.07 || z1 > 0.11 || y0 < 0.045 || y1 > 0.125) continue;
      if (r > 120) { c.verts.forEach((i) => { EYE[i] = eyes.length; }); eyes.push({ x: (c.min[0] + c.max[0]) / 2, y: (c.min[1] + c.max[1]) / 2, z: c.max[2] }); }
      else if (r < 40) lids.push(c);
    }
    for (const c of comps.values()) {
      if (c.hw / c.n < 0.5) continue;
      const r = c.col[0] / c.n, g = c.col[1] / c.n, b = c.col[2] / c.n;
      const minX = Math.min(Math.abs(c.min[0] - head.x), Math.abs(c.max[0] - head.x)) * (Math.sign(c.min[0] - head.x) === Math.sign(c.max[0] - head.x) ? 1 : 0);
      const maxX = Math.max(Math.abs(c.min[0] - head.x), Math.abs(c.max[0] - head.x));
      const z0 = c.min[2] - head.z, z1 = c.max[2] - head.z;
      const headphones = c.n > 300 && r > g * 2;
      const skinish = r > g && r < g * 1.8 && g >= b * 0.92 && r > 55;
      const glasses = !skinish && ((z0 > 0.1 && c.n < 300) || (c.n < 30 && z0 > 0.04 && minX > 0.07));
      const puff = maxX > 0.14 || (c.n < 10 && maxX > 0.09 && z1 < -0.04);
      if (headphones || glasses || puff) c.verts.forEach((i) => hidden.add(i));
      else if (c.n >= 300 && Math.max(r, g, b) < 70 && Math.max(r, g, b) - Math.min(r, g, b) < 12) c.verts.forEach((i) => hairV.add(i));
    }


    // ---- body measurements ----
    const waistY = hips.y + 0.05, kurtiCut = hips.y - 0.04;
    const step = 0.02, bands = [];
    for (let y = 0; y <= lArm.y + 0.1; y += step) bands.push({ rx: 0, zf: -9, zb: 9 });
    const tmp = [0, 0, 0];
    let skinR = 0, skinG = 0, skinB = 0, skinN = 0;
    let earX = 0, earY = head.y + 0.07, earZ = head.z;
    for (let i = 0; i < count; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      if (AW[i] < 0.3 && HW[i] < 0.5) {
        const b = bands[Math.round(y / step)];
        if (b) { b.rx = Math.max(b.rx, Math.abs(x)); b.zf = Math.max(b.zf, z); b.zb = Math.min(b.zb, z); }
      }
      const c = sample(uvA.getX(i), uvA.getY(i), tmp);
      if (AW[i] > 0.9 && isSkin(c)) { skinR += c[0]; skinG += c[1]; skinB += c[2]; skinN++; }
      if (FACE[i] && isSkin(c) && y > head.y + 0.03 && y < head.y + 0.13 && Math.abs(x) > earX && z > head.z - 0.04) { earX = Math.abs(x); earY = y; earZ = z; }
    }
    const SKIN0 = skinN ? [skinR / skinN, skinG / skinN, skinB / skinN] : [150, 98, 70];
    const SKIN = [186, 124, 86], LIFT = 1;
    const toneSkin = (o, c, k = 1) => { // even, warm skin; original brightness only as gentle shading
      const lum = (c[0] + c[1] + c[2]) / (SKIN0[0] + SKIN0[1] + SKIN0[2]);
      return set(o, SKIN, k * THREE.MathUtils.clamp(0.92 + (lum - 1) * 0.3, 0.8, 1.05));
    };
    // smooth envelope: widest point above (so the skirt hangs, not clings)
    let rx = 0, zf = -9, zb = 9;
    for (let i = bands.length - 1; i >= 0; i--) {
      const b = bands[i];
      if (b.rx > 0) { rx = Math.max(rx * 0.995, b.rx); zf = Math.max(zf - 0.0005, b.zf); zb = Math.min(zb + 0.0005, b.zb); }
      b.Rx = rx; b.Zf = zf; b.Zb = zb;
    }
    const env = (y) => {
      const f = THREE.MathUtils.clamp(y / step, 0, bands.length - 1), i = Math.floor(f), j = Math.min(i + 1, bands.length - 1), k = f - i;
      const A = bands[i], B = bands[j];
      return { rx: A.Rx + (B.Rx - A.Rx) * k, zf: A.Zf + (B.Zf - A.Zf) * k, zb: A.Zb + (B.Zb - A.Zb) * k };
    };
    const rawBand = (y) => bands[THREE.MathUtils.clamp(Math.round(y / step), 0, bands.length - 1)];
    const chestY = (waistY + lArm.y) / 2 + 0.05;
    const cb = rawBand(chestY), cz = (cb.zf + cb.zb) / 2, chestZ = cb.zf;
    const surfZ = (x, y, front = true) => { // body surface z near (x, y)
      let best = front ? -9 : 9;
      for (let i = 0; i < count; i++) {
        if (AW[i] > 0.4 || Math.abs(P[i * 3] - x) > 0.018 || Math.abs(P[i * 3 + 1] - y) > 0.018) continue;
        best = front ? Math.max(best, P[i * 3 + 2]) : Math.min(best, P[i * 3 + 2]);
      }
      return Math.abs(best) > 8 ? (front ? rawBand(y).zf : rawBand(y).zb) : best;
    };

    // ---- palette (Lala staff uniform) ----
    const PINK = [206, 26, 72], WHITE = [246, 238, 232], TRIM = [150, 152, 162], GOLD = [214, 168, 82];
    const CREAM = [228, 212, 178], JUTTI = [58, 22, 26], HAIR = [20, 14, 12];

    // butta print: small 4-petal flowers on a staggered grid (in metres)
    const SP = 0.042;
    const butta = (s, y) => {
      const row = Math.floor(y / SP), off = (row & 1) * SP * 0.5;
      const ds = ((s + off) % SP + SP) % SP - SP / 2, dy = ((y % SP) + SP) % SP - SP / 2;
      const r = Math.hypot(ds, dy), a = Math.atan2(dy, ds);
      const R = 0.0062 * (0.45 + 0.55 * Math.abs(Math.cos(2 * a)));
      return THREE.MathUtils.clamp((R - r) / 0.0011 + 0.5, 0, 1);
    };
    const mix = (o, a, b, k) => { o[0] = a[0] + (b[0] - a[0]) * k; o[1] = a[1] + (b[1] - a[1]) * k; o[2] = a[2] + (b[2] - a[2]) * k; return o; };
    const set = (o, c, k = 1) => { o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; return o; };

    // neckline: rounded V at the front, high at the back
    const neckTop = lArm.y + 0.05;
    const neckY = (x, z) => {
      const front = z > cz;
      const w = front ? 0.118 : 0.075;
      if (Math.abs(x) > w) return 9;
      if (!front) return neckTop - 0.035 * (1 - Math.pow(Math.abs(x) / w, 2));
      return neckTop - 0.17 * Math.max(0, 1 - Math.pow(Math.abs(x) / w, 1.5));
    };
    const shoulderL = lArm, shoulderR = rArm;
    const dirL = lFore.clone().sub(lArm).normalize(), dirR = rFore.clone().sub(rArm).normalize();
    const SLEEVE = 0.19;

    // per-pixel colour of the outfit
    const pv = new V3(), d3 = new V3();
    let faceTri = false, eyeTri = -1;
    function shade(o, x, y, z, aw, hw, u, vv) {
      const orig = sample(u, vv, o);
      if (hw > 0.5) { // head / neck: keep the face, clean the hair
        const mx = Math.max(orig[0], orig[1], orig[2]), mn = Math.min(orig[0], orig[1], orig[2]);
        if (faceTri) {
          const ear = Math.abs(x) > earX - 0.02 && Math.abs(y - earY) < 0.04 && z > head.z - 0.03;
          const hairZone = y > head.y + 0.19 || (!ear && z < head.z + 0.03 && y > head.y + 0.07) || (!ear && Math.abs(x) > 0.075 && y > head.y + 0.12);
          if (hairZone) {
            if (Math.abs(x) < 0.0032 && z > head.z - 0.01 && y > head.y + 0.15) return set(o, SKIN, 0.82); // middle parting
            return set(o, HAIR, 1.05 + 0.12 * Math.sin(x * 700 + y * 90));
          }
          const lum0 = (orig[0] + orig[1] + orig[2]) / (SKIN0[0] + SKIN0[1] + SKIN0[2]);
          const mouth = Math.abs(x) < 0.03 && y > head.y - 0.005 && y < head.y + 0.045 && z > head.z + 0.08;
          if (mouth && lum0 < 0.72) return set(o, [168, 26, 46], 0.95); // red lipstick
          // soft contour under the cheekbones, a touch of blush on top
          const ax = Math.abs(x), dy = y - head.y;
          let k = 1 - 0.1 * THREE.MathUtils.clamp((ax - 0.045) / 0.04, 0, 1) * THREE.MathUtils.clamp(1 - Math.abs(dy - 0.035) / 0.05, 0, 1);
          toneSkin(o, orig, k);
          const blush = Math.max(0, 1 - Math.hypot((ax - 0.05) / 0.022, (dy - 0.07) / 0.018));
          if (blush > 0) mix(o, o, [196, 96, 92], blush * 0.22);
          return o;
        }
        if (eyeTri >= 0) { // sclera, warm brown iris, pupil and a catch-light
          const e = eyes[eyeTri], d = Math.hypot(x - e.x, (y - e.y) * 1.05);
          if (z < e.z - 0.014) return set(o, [228, 220, 214]);
          if (d < 0.0034) return set(o, [12, 8, 6]);
          if (Math.hypot(x - e.x - 0.0022, y - e.y - 0.0026) < 0.0013) return set(o, [255, 255, 255]);
          if (d < 0.0082) return set(o, [92, 54, 30], 0.75 + 0.4 * (d / 0.0082));
          if (d < 0.0092) return set(o, [40, 24, 16]);
          return set(o, [236, 229, 222], 1 - 0.12 * THREE.MathUtils.clamp((d - 0.009) / 0.01, 0, 1));
        }
        if (isSkin(orig) && orig[2] < orig[1]) return toneSkin(o, orig); // neck
        return set(o, HAIR, 1 + 0.15 * (Math.max(orig[0], orig[1], orig[2]) / 255));
      }
      if (aw > 0.4) { // arms: short fitted sleeve, then skin
        const left = x > 0, S = left ? shoulderL : shoulderR, D = left ? dirL : dirR;
        const along = d3.set(x, y, z).sub(S).dot(D);
        if (along < SLEEVE) {
          if (along > SLEEVE - 0.012) return set(o, TRIM);
          if (along > SLEEVE - 0.02) return set(o, WHITE, 0.9);
          pv.set(x, y, z).sub(S); const rad = pv.sub(D.clone().multiplyScalar(pv.dot(D)));
          const s = Math.atan2(rad.z, rad.y) * 0.05;
          return mix(o, PINK, WHITE, butta(s, along));
        }
        if (!isSkin(orig)) {
          const along2 = d3.set(x, y, z).sub(S).length();
          return along2 > 0.5 ? set(o, GOLD) : set(o, SKIN, LIFT); // anything at the wrist becomes a bangle
        }
        return toneSkin(o, orig);
      }
      if (y > kurtiCut) { // kurti bodice
        const ny = neckY(x, z);
        if (y > ny + 0.014) return set(o, SKIN, LIFT);
        if (y > ny) return set(o, TRIM);
        if (y > ny - 0.006) return set(o, WHITE, 0.92);
        // embroidered yoke below the V
        if (z > cz && Math.abs(x) < 0.05 && y > ny - 0.14) {
          const ax = Math.abs(x), lv = ny - y;
          const line = Math.abs(ax - 0.035 * (1 - lv / 0.14)) < 0.0022 || (ax < 0.0022 && lv > 0.02) ||
            Math.abs(Math.hypot(ax - 0.014, (lv % 0.045) - 0.022) - 0.011) < 0.0016;
          if (line) return set(o, TRIM, 1.05);
        }
        const s = Math.atan2(x, z - cz) * 0.16;
        return mix(o, PINK, WHITE, butta(s, y));
      }
      if (y < 0.075) { // juttis
        return y > 0.062 ? set(o, GOLD, 0.9) : set(o, JUTTI, 0.9 + 0.1 * Math.sin(x * 900) * Math.sin(z * 900));
      }
      // churidar: soft cream with gathers at the ankle
      const k = y < 0.26 ? 0.9 + 0.1 * Math.sin(y * 420 + Math.sin(Math.atan2(x, z) * 3) * 2) : 0.97 + 0.03 * Math.sin(y * 60);
      return set(o, CREAM, k);
    }

    // ---- rasterise every triangle into a new 2048 texture ----
    const W = 2048, H = 2048;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d'); cx.imageSmoothingEnabled = true; cx.drawImage(src, 0, 0, W, H);
    const img = cx.getImageData(0, 0, W, H), px = img.data;
    const ncv = document.createElement('canvas'); ncv.width = W; ncv.height = H;
    const ncx = ncv.getContext('2d'); ncx.drawImage(mat.normalMap.image, 0, 0, W, H);
    const nimg = ncx.getImageData(0, 0, W, H), npx = nimg.data;
    const done = new Uint8Array(W * H);
    const index = geo.index.array, col = [0, 0, 0];
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t], b = index[t + 1], c = index[t + 2];
      const ax = uvA.getX(a) * W, ay = uvA.getY(a) * H, bx = uvA.getX(b) * W, by = uvA.getY(b) * H, qx = uvA.getX(c) * W, qy = uvA.getY(c) * H;
      const area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, qx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, qy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, qy)));
      faceTri = FACE[a] === 1; eyeTri = EYE[a];
      const clothed = HW[a] + HW[b] + HW[c] < 1.5; // head pixels keep their texture detail in the normal map
      for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
        const sxp = X + 0.5, syp = Y + 0.5;
        let w0 = ((bx - sxp) * (qy - syp) - (by - syp) * (qx - sxp)) / area;
        let w1 = ((qx - sxp) * (ay - syp) - (qy - syp) * (ax - sxp)) / area;
        let w2 = 1 - w0 - w1;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
        const p = Y * W + X;
        const x = P[a * 3] * w0 + P[b * 3] * w1 + P[c * 3] * w2;
        const y = P[a * 3 + 1] * w0 + P[b * 3 + 1] * w1 + P[c * 3 + 1] * w2;
        const z = P[a * 3 + 2] * w0 + P[b * 3 + 2] * w1 + P[c * 3 + 2] * w2;
        const aw = AW[a] * w0 + AW[b] * w1 + AW[c] * w2, hw = HW[a] * w0 + HW[b] * w1 + HW[c] * w2;
        shade(col, x, y, z, aw, hw, sxp / W, syp / H);
        px[p * 4] = col[0]; px[p * 4 + 1] = col[1]; px[p * 4 + 2] = col[2];
        if (clothed && hw < 0.5) { npx[p * 4] = 128; npx[p * 4 + 1] = 128; npx[p * 4 + 2] = 255; }
        done[p] = 1;
      }
    }
    // grow islands a few pixels so seams never show the old colours
    for (let it = 0; it < 4; it++) {
      const grow = [];
      for (let Y = 1; Y < H - 1; Y++) for (let X = 1; X < W - 1; X++) {
        const p = Y * W + X; if (done[p]) continue;
        const n = done[p - 1] ? p - 1 : done[p + 1] ? p + 1 : done[p - W] ? p - W : done[p + W] ? p + W : -1;
        if (n >= 0) grow.push(p, n);
      }
      for (let i = 0; i < grow.length; i += 2) {
        const p = grow[i], n = grow[i + 1];
        for (let ch = 0; ch < 3; ch++) { px[p * 4 + ch] = px[n * 4 + ch]; npx[p * 4 + ch] = npx[n * 4 + ch]; }
        done[p] = 1;
      }
    }
    cx.putImageData(img, 0, 0); ncx.putImageData(nimg, 0, 0);
    const map = new THREE.CanvasTexture(cv); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = maxAniso;
    const nmap = new THREE.CanvasTexture(ncv); nmap.flipY = false; nmap.colorSpace = THREE.NoColorSpace;
    mat.map = map; mat.normalMap = nmap; mat.normalScale.set(0.6, 0.6);
    mat.metalness = 0; mat.metalnessMap = null; mat.roughnessMap = null; mat.roughness = 0.68;
    if ('specularColorMap' in mat) { mat.specularColorMap = null; mat.specularIntensity = 0.35; }
    mat.envMapIntensity = 0.45; mat.needsUpdate = true;

    // ---- sleek hair: pull the big curls in to a neat head shape ----
    const HC = new V3(0, head.y + 0.108, head.z - 0.012), HR = new V3(0.102, 0.13, 0.118);
    const pos = geo.attributes.position, F = new THREE.Matrix4(), Fi = new THREE.Matrix4(), bm = new THREE.Matrix4();
    const base = new V3(), q = new V3();
    mesh.skeleton.update();
    for (let i = 0; i < count; i++) {
      if (!hairV.has(i)) continue;
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      q.set(x, y, z).sub(HC).divide(HR);
      const L = q.length(); if (L <= 1) continue;
      const target = q.multiplyScalar(1 / L).multiply(HR).add(HC);
      // invert the skinning for this vertex
      F.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k); if (!w) continue;
        const bi = si.getComponent(i, k);
        bm.multiplyMatrices(sk[bi].matrixWorld, mesh.skeleton.boneInverses[bi]);
        for (let e = 0; e < 16; e++) F.elements[e] += bm.elements[e] * w;
      }
      F.premultiply(mesh.bindMatrixInverse).multiply(mesh.bindMatrix).premultiply(mesh.matrixWorld);
      Fi.copy(F).invert();
      base.copy(target).applyMatrix4(Fi);
      pos.setXYZ(i, base.x, base.y, base.z);
    }
    const moveTo = (i, target) => {
      F.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k); if (!w) continue;
        const bi = si.getComponent(i, k);
        bm.multiplyMatrices(sk[bi].matrixWorld, mesh.skeleton.boneInverses[bi]);
        for (let e = 0; e < 16; e++) F.elements[e] += bm.elements[e] * w;
      }
      F.premultiply(mesh.bindMatrixInverse).multiply(mesh.bindMatrix).premultiply(mesh.matrixWorld);
      base.copy(target).applyMatrix4(Fi.copy(F).invert());
      pos.setXYZ(i, base.x, base.y, base.z);
    };
    // jaw & cheeks a little narrower (V-shaped face); top and neck seam untouched
    for (const i of faceC.verts) {
      const dy = P[i * 3 + 1] - head.y;
      if (dy < -0.03 || dy > 0.065 || P[i * 3 + 2] < head.z - 0.02) continue;
      const k = 1 - 0.085 * Math.sin(Math.PI * (dy + 0.03) / 0.095);
      moveTo(i, q.set((P[i * 3] - head.x) * k + head.x, P[i * 3 + 1], P[i * 3 + 2]));
    }
    for (const c of lids) {
      const top = c.max[1];
      for (const i of c.verts) moveTo(i, q.set(P[i * 3], top - (top - P[i * 3 + 1]) * 0.42, P[i * 3 + 2]));
    }
    // thinner, arched eyebrows; small gold nose pin
    for (const c of comps.values()) {
      if (c.hw / c.n < 0.5 || hidden.has(c.verts[0])) continue;
      const y0 = c.min[1] - head.y, z1 = c.max[2] - head.z, dark = c.col[0] / c.n < 40;
      if (dark && y0 > 0.105 && z1 > 0.1 && c.n < 260) {
        const mx = (c.min[0] + c.max[0]) / 2, my = (c.min[1] + c.max[1]) / 2, hwid = (c.max[0] - c.min[0]) / 2;
        for (const i of c.verts) {
          const t = (P[i * 3] - mx) / hwid;
          moveTo(i, q.set(P[i * 3], my + (P[i * 3 + 1] - my) * 0.5 + 0.004 * (1 - t * t), P[i * 3 + 2]));
        }
      }
      const skinish = c.col[0] / c.n > 60 && c.col[0] < c.col[1] * 1.8;
      if (skinish && c.min[2] - head.z > 0.1 && Math.abs((c.min[0] + c.max[0]) / 2 - head.x) < 0.006) {
        const pin = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 10, 8), M.gold);
        pin.position.set(head.x + 0.012, c.min[1] + 0.006, c.max[2] - 0.009); headOut.add(pin);
      }
    }
    // glasses, headphones and hair puffs fold away to nothing
    for (const c of comps.values()) {
      if (!hidden.has(c.verts[0])) continue;
      const k = c.verts[0], X = pos.getX(k), Y = pos.getY(k), Z = pos.getZ(k);
      for (const i of c.verts) pos.setXYZ(i, X, Y, Z);
    }
    pos.needsUpdate = true; geo.computeBoundingSphere();

    // ---- kurti skirt: A-line, side slits, printed hem border ----
    const knee = 0.47, top = kurtiCut + 0.03, slitTop = hips.y - 0.13;
    const circ = TAU * (env(knee + 0.05).rx + 0.08);
    const kurtiTex = canvasTex(2048, 1024, (g, w, h) => {
      g.fillStyle = `rgb(${PINK})`; g.fillRect(0, 0, w, h);
      const mpx = w / circ, mpy = h / (top - knee);
      const hemH = 0.075 * mpy;
      for (let yy = 0; yy < h - hemH; yy += SP * mpy) {
        const row = Math.round(yy / (SP * mpy));
        for (let xx = (row & 1) * SP * mpx * 0.5; xx < w; xx += SP * mpx) {
          g.save(); g.translate(xx, yy); g.fillStyle = `rgb(${WHITE})`;
          for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.ellipse(0, -2.6 * mpx / 1000 * 1.9, 1.5 * mpx / 1000 * 1.9, 3.1 * mpx / 1000 * 1.9, 0, 0, TAU); g.fill(); }
          g.restore();
        }
      }
      // hem: white lace band, pink-white diagonal stripes, trim line
      const y0 = h - hemH;
      g.fillStyle = `rgb(${TRIM})`; g.fillRect(0, y0, w, hemH * 0.1);
      g.fillStyle = `rgb(${WHITE})`; g.fillRect(0, y0 + hemH * 0.1, w, hemH * 0.28);
      g.fillStyle = `rgb(${PINK})`;
      for (let xx = 0; xx < w; xx += 14) { g.beginPath(); g.arc(xx + 7, y0 + hemH * 0.24, 4.5, 0, TAU); g.fill(); }
      g.save(); g.beginPath(); g.rect(0, y0 + hemH * 0.38, w, hemH * 0.55); g.clip();
      g.fillStyle = `rgb(${PINK})`; g.fillRect(0, y0 + hemH * 0.38, w, hemH * 0.55);
      g.strokeStyle = `rgb(${WHITE})`; g.lineWidth = 5;
      for (let xx = -hemH; xx < w + hemH; xx += 16) { g.beginPath(); g.moveTo(xx, y0 + hemH * 0.38); g.lineTo(xx + hemH * 0.55, y0 + hemH * 0.93); g.stroke(); }
      g.restore();
      g.fillStyle = `rgb(${TRIM})`; g.fillRect(0, h - hemH * 0.07, w, hemH * 0.07);
    });
    kurtiTex.wrapT = THREE.ClampToEdgeWrapping;
    const kurtiMat = new THREE.MeshStandardMaterial({ map: kurtiTex, roughness: 0.7, side: THREE.DoubleSide, envMapIntensity: 0.45 });
    {
      const rings = 40, radial = 144, posA = [], uvs = [], idx = [];
      for (let j = 0; j <= rings; j++) {
        const vv = j / rings, y = top - (top - knee) * vv;
        const e = env(y), flare = Math.pow(vv, 1.4);
        const Rx = e.rx + 0.012 + 0.07 * flare, Rz = (e.zf - e.zb) / 2 + 0.014 + 0.045 * flare, zc = (e.zf + e.zb) / 2;
        for (let i = 0; i <= radial; i++) {
          const u = i / radial, th = u * TAU;
          const fold = 1 + flare * 0.025 * Math.sin(th * 14 + 1.3);
          posA.push(Math.sin(th) * Rx * fold, y + (j === rings ? 0.004 * Math.sin(th * 7) : 0), zc + Math.cos(th) * Rz * fold);
          uvs.push(u, 1 - vv); // canvas top = waist, bottom = hem
        }
      }
      const slitW = 0.035;
      for (let j = 0; j < rings; j++) for (let i = 0; i < radial; i++) {
        const y = top - (top - knee) * ((j + 0.5) / rings), th = ((i + 0.5) / radial) * TAU;
        if (y < slitTop && (Math.abs(th - Math.PI / 2) < slitW * 2 || Math.abs(th - Math.PI * 1.5) < slitW * 2)) continue;
        const a = j * (radial + 1) + i, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx); g.computeVertexNormals();
      const skirt = new THREE.Mesh(g, kurtiMat); skirt.castShadow = true; skirt.receiveShadow = true; out.add(skirt);
    }
    const skirtZ = (y, front) => { const e = env(y), vv = THREE.MathUtils.clamp((top - y) / (top - knee), 0, 1), fl = Math.pow(vv, 1.4); return (e.zf + e.zb) / 2 + (front ? 1 : -1) * ((e.zf - e.zb) / 2 + 0.014 + 0.045 * fl); };

    // ---- net dupatta over the left shoulder, front and back ----
    const netTex = canvasTex(512, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(236,120,150,0.30)'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(250,246,244,0.95)'; g.lineWidth = 5;
      for (let k = -w; k < w * 2; k += 48) {
        g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke();
        g.beginPath(); g.moveTo(k, h); g.lineTo(k + h, 0); g.stroke();
      }
      g.fillStyle = 'rgba(250,246,244,1)';
      for (let yy = 0; yy <= h; yy += 48) for (let xx = 0; xx <= w; xx += 48) { g.beginPath(); g.arc(xx + 24, yy, 5, 0, TAU); g.fill(); }
      // pink borders with a trim line
      for (const [y0, dir] of [[0, 1], [h, -1]]) {
        g.fillStyle = `rgb(${PINK})`; g.fillRect(0, dir > 0 ? 0 : h - 70, w, 70);
        g.fillStyle = `rgb(${WHITE})`;
        for (let xx = 8; xx < w; xx += 32) { g.beginPath(); g.arc(xx, y0 + dir * 35, 6, 0, TAU); g.fill(); }
        g.fillStyle = `rgb(${TRIM})`; g.fillRect(0, dir > 0 ? 64 : h - 70, w, 6);
      }
    }, { repeat: [1, 1] });
    netTex.wrapS = THREE.RepeatWrapping;
    const netMat = new THREE.MeshStandardMaterial({ map: netTex, transparent: true, alphaTest: 0.12, side: THREE.DoubleSide, roughness: 0.75, depthWrite: true });
    const sxL = lArm.x * 0.62;
    const sTop = lArm.y + 0.055;
    const fz = (x, y) => surfZ(x, y, true), bz = (x, y) => surfZ(x, y, false);
    const pts = [
      new V3(sxL - 0.02, knee - 0.02, skirtZ(knee, true) + 0.035),
      new V3(sxL - 0.03, (knee + kurtiCut) / 2, skirtZ((knee + kurtiCut) / 2, true) + 0.03),
      new V3(sxL - 0.035, waistY, fz(sxL - 0.035, waistY) + 0.03),
      new V3(sxL - 0.03, chestY, fz(sxL - 0.03, chestY) + 0.028),
      new V3(sxL, lArm.y - 0.02, fz(sxL, lArm.y - 0.02) + 0.022),
      new V3(sxL + 0.005, sTop, cz + 0.035),
      new V3(sxL + 0.005, sTop - 0.005, cz - 0.035),
      new V3(sxL, lArm.y - 0.03, bz(sxL, lArm.y - 0.03) - 0.022),
      new V3(sxL - 0.01, waistY + 0.05, bz(sxL - 0.01, waistY + 0.05) - 0.03),
      new V3(sxL - 0.015, kurtiCut - 0.05, skirtZ(kurtiCut - 0.05, false) - 0.03),
      new V3(sxL - 0.02, knee + 0.02, skirtZ(knee, false) - 0.04),
    ];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const seg = 160, Lc = curve.getLength(), width = 0.24;
    const pA = [], uA = [], iA = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, p = curve.getPointAt(t), tan = curve.getTangentAt(t);
      const outv = new V3(p.x - lArm.x * 0.3, 0, p.z - cz); if (p.y > lArm.y - 0.04) outv.y = (p.y - lArm.y + 0.04) * 6;
      outv.normalize();
      const side = tan.clone().cross(outv).normalize();
      if (side.x < 0) side.negate();
      for (const s of [0.5, -0.5]) {
        const w = width * (p.y > lArm.y - 0.05 ? 0.62 : 1); // gathered on the shoulder
        const qq = p.clone().addScaledVector(side, w * s).addScaledVector(outv, 0.008 * Math.sin(t * 50 + s * 4));
        pA.push(qq.x, qq.y, qq.z); uA.push((t * Lc) / 0.25, s + 0.5);
      }
    }
    for (let i = 0; i < seg; i++) { const a = i * 2; iA.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(pA, 3));
    dg.setAttribute('uv', new THREE.Float32BufferAttribute(uA, 2));
    dg.setIndex(iA); dg.computeVertexNormals();
    const dupatta = new THREE.Mesh(dg, netMat); dupatta.castShadow = true; out.add(dupatta);

    // ---- gold chain with a small pendant ----
    const goldM = new THREE.MeshStandardMaterial({ color: 0xd9a74c, metalness: 1, roughness: 0.28, envMapIntensity: 1.2 });
    const nTop = neckTop - 0.005, vBot = neckY(0, cz + 1) + 0.03;
    const chainPts = [];
    for (let k = 0; k <= 12; k++) {
      const a = k / 12, x = -0.055 + 0.11 * a, y = nTop - (nTop - vBot) * Math.sin(a * Math.PI);
      chainPts.push(new V3(x, y, fz(x, y) + 0.004 + (1 - Math.sin(a * Math.PI)) * 0.006));
    }
    const chain = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chainPts), 48, 0.0018, 6), goldM); out.add(chain);
    const pend = new THREE.Mesh(new THREE.SphereGeometry(0.009, 16, 12), goldM);
    pend.scale.set(1, 1.35, 0.45); pend.position.set(0, vBot - 0.011, fz(0, vBot - 0.011) + 0.006); out.add(pend);
    const stone = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 10, 8), new THREE.MeshStandardMaterial({ color: 0xb3123a, roughness: 0.2 }));
    stone.position.copy(pend.position).add(new V3(0, 0, 0.004)); out.add(stone);

    // ---- head pieces (move with the head): jhumkas, bindi, ponytail ----
    for (const sgn of [1, -1]) {
      const j = new THREE.Group();
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), goldM); j.add(stud);
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 16, 10, 0, TAU, 0, Math.PI / 2), goldM);
      bell.rotation.x = Math.PI; bell.position.y = -0.012; bell.scale.y = 1.4; j.add(bell);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 6), goldM); bead.position.y = -0.03; j.add(bead);
      j.position.set(sgn * (earX + 0.01), Math.min(earY - 0.055, head.y + 0.065), earZ - 0.012);
      headOut.add(j);
    }
    const by = head.y + 0.135;
    let bzF = -9;
    for (let i = 0; i < count; i++) if (Math.abs(P[i * 3]) < 0.012 && Math.abs(P[i * 3 + 1] - by) < 0.012) bzF = Math.max(bzF, P[i * 3 + 2]);
    if (bzF > -9) {
      const bindi = new THREE.Mesh(new THREE.SphereGeometry(0.005, 10, 8), new THREE.MeshStandardMaterial({ color: 0x9e0f2a, roughness: 0.35 }));
      bindi.position.set(0, by, bzF + 0.0015); bindi.scale.z = 0.35; headOut.add(bindi);
    }
    const hairTex = canvasTex(256, 512, (g, w, h) => {
      g.fillStyle = '#140e0c'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 420; k++) {
        const x = Math.random() * w, l = 0.3 + Math.random() * 0.7;
        g.strokeStyle = `rgba(${70 + Math.random() * 40},${50 + Math.random() * 25},${40 + Math.random() * 20},${0.25 + Math.random() * 0.35})`;
        g.lineWidth = 1 + Math.random() * 1.5; g.beginPath(); g.moveTo(x, Math.random() * h * 0.2);
        g.bezierCurveTo(x + 6, h * 0.4, x - 6, h * 0.7, x + (Math.random() - 0.5) * 10, h * l); g.stroke();
      }
    });
    const hairMat = new THREE.MeshStandardMaterial({ map: hairTex, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.8 });
    const tie = new V3(0, head.y + 0.13, HC.z - HR.z + 0.005);
    const tail = new THREE.CatmullRomCurve3([
      tie.clone(), tie.clone().add(new V3(0, -0.03, -0.035)), tie.clone().add(new V3(0.005, -0.12, -0.05)),
      tie.clone().add(new V3(-0.005, -0.24, -0.035)), tie.clone().add(new V3(0.008, -0.34, -0.02)),
    ]);
    const tg = new THREE.TubeGeometry(tail, 40, 1, 14);
    { // taper the tube
      const tp = tg.attributes.position, c = new V3();
      for (let i = 0; i < tp.count; i++) {
        const ring = Math.floor(i / 15), t = ring / 40;
        tail.getPointAt(Math.min(1, t), c);
        const r = 0.03 * (1 - t * 0.7) * (t < 0.08 ? 0.6 + t * 5 : 1) + 0.004;
        v.fromBufferAttribute(tp, i).sub(c).normalize().multiplyScalar(r).add(c);
        tp.setXYZ(i, v.x, v.y, v.z);
      }
      tg.computeVertexNormals();
    }
    const tailMesh = new THREE.Mesh(tg, hairMat); tailMesh.castShadow = true; headOut.add(tailMesh);
    // jasmine (malli poo) strand around the braid tie
    const jasmine = new THREE.MeshStandardMaterial({ color: 0xfbf7ee, roughness: 0.6, emissive: 0x2a2620 });
    const bud = new THREE.SphereGeometry(0.0062, 8, 6);
    const tie0 = tail.getPointAt(0.05);
    for (let k = 0; k < 34; k++) {
      const a = (k / 33) * Math.PI * 1.25 - Math.PI * 0.62, hang = Math.max(0, Math.abs(a) - 0.5) * 0.09;
      const m = new THREE.Mesh(bud, jasmine);
      m.position.set(tie0.x + Math.sin(a) * 0.05, tie0.y - hang * 1.6 + 0.008 * Math.sin(k * 2.1), tie0.z - 0.006 + Math.cos(a) * -0.012 - hang * 0.2);
      m.scale.set(1, 1.3 + 0.3 * Math.sin(k * 1.7), 1); headOut.add(m);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 24), goldM);
    band.position.copy(tail.getPointAt(0.06)); band.lookAt(tail.getPointAt(0.12)); headOut.add(band);
  }

  onProgress(0.86); await tick();

  // =====================================================================
  // LIGHTING
  // =====================================================================
  scene.add(new THREE.HemisphereLight(0xfff0dc, 0x80523e, LITE ? 0.78 : 0.62));
  const spot = (x, y, z, tx, ty, tz, I, shadow, angle = 0.5) => {
    const s = new THREE.SpotLight(0xffe6c6, I, 14, angle, 0.7, 1.6);
    s.position.set(x, y, z); s.target.position.set(tx, ty, tz);
    if (shadow) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0004; s.shadow.radius = 4; }
    scene.add(s, s.target); return s;
  };
  spot(0.6, HALL.h - 0.1, BILL.z + 1.0, BILL.x, 1.0, BILL.z, 34, !LITE);
  SALES.forEach((t, i) => spot(t.side * 0.4, HALL.h - 0.1, t.z + 1.2, t.side * (TABLE_X + 0.4), 0.9, t.z, 34, i === 0 && !LITE));
  spot(0, HALL.h - 0.1, HALL.zMin + 4, 0, 1.8, HALL.zMin + 0.4, 34, false);
  const pt = (x, y, z, I, d) => { const l = new THREE.PointLight(0xffd6a0, I, d, 1.6); l.position.set(x, y, z); scene.add(l); };
  pt(0, 3.0, RINGZ, 12, 12); pt(0, 3.4, 7.5, 8, 10); pt(0, 3.4, -4, 9, 11); pt(0, 3.4, -10, 8, 10);
  if (!LITE) { pt(-3.8, 2.6, 0, 4, 6); pt(-3.8, 2.6, -7, 4, 6); pt(3.8, 2.6, -1, 4, 6); pt(3.8, 2.6, -8, 4, 6); }

  // =====================================================================
  // POST-PROCESSING
  // =====================================================================
  // Full quality: MSAA + a soft glow (bloom). Light version draws straight to the screen.
  let composer = null;
  if (!LITE) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.5, 1.05));
    composer.addPass(new OutputPass());
  }
  const draw = (dt) => { if (composer) composer.render(dt); else renderer.render(scene, camera); };

  // Keep it smooth: watch the real frame rate and lower (or raise) the drawing resolution.
  // A computer that still cannot keep up drops the glow pass and becomes the light version.
  const perf = { frames: 0, time: 0, slow: 0 };
  function setPixelRatio(pr) {
    Q.pr = Math.round(pr * 100) / 100;
    renderer.setPixelRatio(Q.pr); if (composer) composer.setPixelRatio(Q.pr);
    resize();
  }
  function watchPerf(rawDt) {
    if (document.hidden || rawDt > 0.25) return; // background tab or a hiccup: ignore
    perf.frames++; perf.time += rawDt;
    if (perf.time < 1.5) return;
    const fps = perf.frames / perf.time; perf.frames = 0; perf.time = 0;
    if (fps < 45) {
      perf.slow++;
      if (Q.pr > Q.minPr + 0.01) setPixelRatio(Math.max(Q.minPr, Q.pr - (fps < 30 ? 0.25 : 0.12)));
      else if (composer && perf.slow >= 3) { composer = null; Q.lite = true; renderer.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
    } else {
      perf.slow = 0;
      if (fps > 57 && Q.pr < Q.maxPr - 0.01) setPixelRatio(Math.min(Q.maxPr, Q.pr + 0.08));
    }
  }

  // =====================================================================
  // CAMERA — scroll tour between stations, explore walk, 360 orbit
  // =====================================================================
  const N = STATIONS.length, stepP = 1 / (N - 1);
  const posCurve = new THREE.CatmullRomCurve3(STATIONS.map((s) => new V3(...s.pos)), false, 'centripetal');
  const tgtCurve = new THREE.CatmullRomCurve3(STATIONS.map((s) => new V3(...s.target)), false, 'centripetal');
  const tour = { cur: 0, target: 0, vel: { v: 0 }, lastInput: 0, dir: 0, snapped: true, station: -1, atStart: null };
  const state = { mode: 'tour' };
  const camPos = posCurve.getPoint(0), camTgt = tgtCurve.getPoint(0);
  let tween = null;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function flyTo(view, dur, done) { tween = { fromP: camPos.clone(), fromT: camTgt.clone(), toP: view.pos.clone(), toT: view.target.clone(), t: 0, dur, done }; }
  // Walk like a visitor: step out into the centre aisle, walk along it facing forward,
  // then turn towards the next table — instead of sliding straight through furniture.
  const AISLE = 0.55, EYE = 1.62;
  function walkTo(view, done) {
    const from = camPos.clone(), to = view.pos.clone();
    const pts = [from];
    const out = new V3(THREE.MathUtils.clamp(from.x, -AISLE, AISLE), EYE, from.z);
    const inn = new V3(THREE.MathUtils.clamp(to.x, -AISLE, AISLE), EYE, to.z);
    const dz = to.z - from.z;
    if (from.distanceTo(out) > 0.3) pts.push(out.clone().setZ(from.z + Math.sign(dz) * Math.min(0.6, Math.abs(dz) * 0.2)));
    if (Math.abs(dz) > 2.2) { const mid = out.clone().lerp(inn, 0.5); mid.x = 0; pts.push(mid); }
    if (to.distanceTo(inn) > 0.3) pts.push(inn.clone().setZ(to.z - Math.sign(dz) * Math.min(0.6, Math.abs(dz) * 0.2)));
    pts.push(to);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const len = curve.getLength();
    const dirFrom = camTgt.clone().sub(camPos).normalize(), dirTo = view.target.clone().sub(view.pos);
    const tgtDist = dirTo.length(); dirTo.normalize();
    tween = { walk: true, curve, len, dirFrom, dirTo, tgtDist, toP: to, toT: view.target.clone(), t: 0, dur: THREE.MathUtils.clamp(1.1 + len / 1.9, 1.6, 5.5), done };
  }
  const walkDir = new V3(), walkTan = new V3();
  function stepWalk(tw, k) {
    tw.curve.getPointAt(k, camPos);
    // a light footstep bob that fades out at both ends
    camPos.y += Math.sin(k * tw.len * 3.6) * 0.012 * Math.sin(Math.PI * k);
    tw.curve.getTangentAt(Math.min(0.999, Math.max(0.001, k)), walkTan); walkTan.y = 0; walkTan.normalize();
    const s1 = smoothstepK(0, 0.28, k), s2 = smoothstepK(0.55, 1, k);
    walkDir.copy(tw.dirFrom).lerp(walkTan, s1).lerp(tw.dirTo, s2).normalize();
    camTgt.copy(camPos).addScaledVector(walkDir, THREE.MathUtils.lerp(3, tw.tgtDist, s2));
  }
  const smoothstepK = (a, b, x) => { const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const easeWalk = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
  function snap() {
    const f = tour.target / stepP;
    let i = tour.dir > 0 ? Math.ceil(f - 0.12) : tour.dir < 0 ? Math.floor(f + 0.12) : Math.round(f);
    i = THREE.MathUtils.clamp(i, 0, N - 1);
    tour.target = i * stepP; tour.snapped = true;
  }

  const mouse = new THREE.Vector2(), mouseS = new THREE.Vector2();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  canvas.parentElement.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
  });

  // ---- explore (first-person walk) ----
  const walk = { yaw: 0, pitch: 0, vel: new V3(), keys: new Set(), drag: null, pinch: null };
  const lookDir = () => new V3(-Math.sin(walk.yaw) * Math.cos(walk.pitch), Math.sin(walk.pitch), -Math.cos(walk.yaw) * Math.cos(walk.pitch));
  function enterExplore() {
    const dir = camTgt.clone().sub(camPos).normalize();
    walk.yaw = Math.atan2(-dir.x, -dir.z); walk.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    walk.vel.set(0, 0, 0); state.mode = 'explore'; canvas.style.cursor = 'grab';
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'explore') return;
    walk.drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (state.mode !== 'explore' || !walk.drag || walk.pinch) return;
    walk.yaw += (e.clientX - walk.drag.x) * 0.0042;
    walk.pitch = THREE.MathUtils.clamp(walk.pitch + (e.clientY - walk.drag.y) * 0.0032, -0.7, 0.6);
    walk.drag.x = e.clientX; walk.drag.y = e.clientY;
  });
  const endDrag = () => { walk.drag = null; if (state.mode === 'explore') canvas.style.cursor = 'grab'; };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => {
    if (state.mode !== 'explore') return;
    e.preventDefault(); walk.vel.addScaledVector(lookDir().setY(0).normalize(), -e.deltaY * 0.0022);
  }, { passive: false });
  canvas.addEventListener('touchstart', (e) => {
    if (state.mode === 'explore' && e.touches.length === 2) walk.pinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (state.mode !== 'explore' || e.touches.length !== 2 || !walk.pinch) return;
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    walk.vel.addScaledVector(lookDir().setY(0).normalize(), (d - walk.pinch) * 0.004); walk.pinch = d;
  }, { passive: true });
  canvas.addEventListener('touchend', () => { walk.pinch = null; });
  window.addEventListener('keydown', (e) => { if (state.mode === 'explore') walk.keys.add(e.key.toLowerCase()); });
  window.addEventListener('keyup', (e) => walk.keys.delete(e.key.toLowerCase()));

  // ---- 360 orbit ----
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, { enabled: false, enableDamping: true, enablePan: false, autoRotateSpeed: 1.4, minDistance: 1.6, maxDistance: 3.4, minPolarAngle: 0.65, maxPolarAngle: 1.62 });
  let orbitLimited = false;

  // ---- click: jump to a station ----
  const ray = new THREE.Raycaster();
  let downAt = null;
  canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5 || state.mode !== 'tour') return;
    const id = pick(e); if (id) onPick(id);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (state.mode !== 'tour' || e.buttons) return;
    canvas.style.cursor = pick(e) ? 'pointer' : 'default';
  });
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const h = ray.intersectObjects(clickable, false)[0];
    return h ? h.object.userData.station : null;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); if (composer) composer.setSize(w, h);
    camera.aspect = w / h; camera.fov = w / h < 1 ? 66 : w / h < 1.5 ? 56 : 50; camera.updateProjectionMatrix();
    if (state.mode === 'about' || state.mode === 'company') { const v = state.mode === 'company' ? companyView() : aboutView(); aboutAt.pos.copy(v.pos); aboutAt.target.copy(v.target); }
    if (state.station && PRES[state.station]) {
      const v = presView(state.station);
      if (state.mode === 'present') { camPos.copy(v.pos); camTgt.copy(v.target); } else if (tween && state.mode === 'transition') { tween.toP.copy(v.pos); tween.toT.copy(v.target); }
    }
  }

  // ---- presentation: a screen rises beside the saleswoman ----
  const PRES = {};
  for (const s of staffSpots) {
    s.parent.updateMatrixWorld(true);
    PRES[s.stationId] = {
      feet: s.parent.localToWorld(new V3(s.x, 0, s.z)),
      n: new V3(0, 0, 1).transformDirection(s.parent.matrixWorld).setY(0).normalize(), // towards the customer
      back: s.stationId === 'billing' ? 0.35 : 1.05, // screen distance behind her (billing: in front of the garment rail)
    };
  }
  PRES.new = { feet: new V3(0, 0, HALL.zMin + 0.45), n: new V3(0, 0, 1), back: -0.35, solo: true };
  const SW = 2.25, SH = 2.25;
  const screen = new THREE.Group(); screen.visible = false; add(screen);
  {
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(SW + 0.1, SH + 0.1, 0.05), new THREE.MeshStandardMaterial({ color: 0x170b11, roughness: 0.35, metalness: 0.4 }));
    bezel.position.z = -0.028; screen.add(bezel);
    for (const [w, h, x, y] of [[SW + 0.16, 0.03, 0, SH / 2 + 0.065], [SW + 0.16, 0.03, 0, -SH / 2 - 0.065], [0.03, SH + 0.16, SW / 2 + 0.065, 0], [0.03, SH + 0.16, -SW / 2 - 0.065, 0]]) box(w, h, 0.03, M.gold, x, y, -0.01, screen);
    const glassTex = canvasTex(256, 256, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#47122a'); gr.addColorStop(1, '#22080f');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    });
    screen.add(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshBasicMaterial({ map: glassTex })));
    const stand = box(0.06, 0.6, 0.04, M.gold, 0, -SH / 2 - 0.35, -0.06, screen); stand.visible = false;
  }
  const scr = { open: 0, want: 0, pending: null, last: null };
  const smooth01 = (a, b, x) => { const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  updaters.push((t, dt) => {
    if (scr.pending && scr.open < 0.01) {
      screen.position.copy(scr.pending.center); screen.lookAt(scr.pending.center.clone().add(scr.pending.n));
      scr.pending = null; scr.want = 1;
    }
    scr.open += THREE.MathUtils.clamp(scr.want - scr.open, -dt * 3.2, dt * 1.6);
    screen.visible = scr.open > 0.002;
    screen.scale.set(Math.max(0.02, smooth01(0, 0.4, scr.open)), Math.max(0.02, smooth01(0.3, 1, scr.open)), 1);
  });
  function presView(id) {
    const P = PRES[id]; if (!P) return null;
    const portrait = camera.aspect < 1;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), a = tanV * camera.aspect;
    const n = P.n, right = new V3(n.z, 0, -n.x);
    const side = P.solo ? 0 : -(SW / 2 + 0.45); // screen on her left as the visitor sees it
    const center = P.feet.clone().addScaledVector(n, -P.back).addScaledVector(right, side).setY(id === 'billing' ? 1.75 : 1.62);
    let pos, target;
    if (P.solo) {
      const Ds = Math.max(SW / 2 / (0.78 * a), SH / 2 / (0.86 * tanV));
      pos = center.clone().addScaledVector(n, Ds); target = center.clone();
    } else if (portrait) {
      // phones: she stands in the top half (head to waist); the product sheet covers the bottom half
      const D = 1.85, y = 1.5;
      pos = P.feet.clone().addScaledVector(n, D).setY(y);
      target = P.feet.clone().setY(y - D * Math.tan(Math.atan(tanV * 0.62)));
    } else {
      const k = P.back;
      // she sits at +0.5 NDC (right), the screen starts at -0.92 NDC (left) and fits vertically
      const D = THREE.MathUtils.clamp(Math.max((-side + SW / 2 - 0.92 * a * k) / (1.42 * a), SH / 2 / (0.88 * tanV) - k), 1.4, 3.4);
      pos = P.feet.clone().addScaledVector(n, D).addScaledVector(right, -0.5 * D * a).setY(center.y);
      target = pos.clone().addScaledVector(n, -1);
    }
    return { pos, target, center, n };
  }
  const corner = new V3(), qS = new THREE.Quaternion();
  function reportScreen() {
    if (!screen.visible) { if (scr.last) { scr.last = null; onScreen(null); } return; }
    screen.getWorldQuaternion(qS);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.set((sx * SW) / 2, (sy * SH) / 2, 0).applyQuaternion(qS).add(screen.position).project(camera);
      x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y);
    }
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const r = { x: ((x0 + 1) / 2) * w, y: ((1 - y1) / 2) * h, w: ((x1 - x0) / 2) * w, h: ((y1 - y0) / 2) * h, open: scr.open, station: state.station };
    scr.last = r; onScreen(r);
  }
  new ResizeObserver(resize).observe(canvas); resize();

  const clock = new THREE.Clock();
  function notifyTour() {
    const station = Math.round(tour.cur / stepP);
    const atStart = tour.target < 1e-4 && tour.cur < 0.03;
    if (station !== tour.station || atStart !== tour.atStart) {
      tour.station = station; tour.atStart = atStart;
      onTour({ index: station, id: STATIONS[station].id, atStart, progress: tour.cur });
    }
  }
  function frame() {
    const rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.05), t = clock.elapsedTime;
    watchPerf(rawDt);
    G.ring.color.setRGB(1, 0.827, 0.58).multiplyScalar(3.8 + Math.sin(t * 1.4) * 0.2);
    chandelier.rotation.y = t * 0.03;
    for (const u of updaters) u(t, dt);

    if (state.mode === 'orbit') {
      if (orbitLimited) {
        const a = orbit.getAzimuthalAngle();
        if (a <= orbit.minAzimuthAngle + 0.02) orbit.autoRotateSpeed = -Math.abs(orbit.autoRotateSpeed);
        if (a >= orbit.maxAzimuthAngle - 0.02) orbit.autoRotateSpeed = Math.abs(orbit.autoRotateSpeed);
      }
      orbit.update(dt); camPos.copy(camera.position); camTgt.copy(orbit.target);
    } else if (tween) {
      // real time (up to 0.2 s per frame), so a slow phone still arrives on time instead of in slow motion
      tween.t = Math.min(1, tween.t + Math.min(rawDt, 0.2) / tween.dur);
      if (tween.fn) {
        tween.fn(tween.t * tween.dur);
      } else if (tween.walk) {
        stepWalk(tween, easeWalk(tween.t));
        if (tween.t >= 1) { camPos.copy(tween.toP); camTgt.copy(tween.toT); }
      } else {
        const k = ease(tween.t);
        camPos.lerpVectors(tween.fromP, tween.toP, k); camTgt.lerpVectors(tween.fromT, tween.toT, k);
      }
      if (tween.t >= 1) { const d = tween.done; tween = null; d && d(); }
    } else if (state.mode === 'about' || state.mode === 'company') {
      // standing on the road: a slow, gentle sway so the shop front feels alive
      camPos.copy(aboutAt.pos); camPos.x += Math.sin(t * 0.22) * 0.45; camPos.y += Math.sin(t * 0.31) * 0.05;
      camTgt.copy(aboutAt.target);
    } else if (state.mode === 'tour') {
      if (!tour.snapped && performance.now() - tour.lastInput > 200) snap();
      tour.cur = smoothDamp(tour.cur, tour.target, tour.vel, 0.62, dt);
      posCurve.getPoint(THREE.MathUtils.clamp(tour.cur, 0, 1), camPos);
      tgtCurve.getPoint(THREE.MathUtils.clamp(tour.cur, 0, 1), camTgt);
      notifyTour();
    }

    if (state.mode === 'explore' && !tween) {
      const f = lookDir().setY(0).normalize(), rgt = new V3(-f.z, 0, f.x), k = walk.keys, acc = 9 * dt;
      if (k.has('w') || k.has('arrowup')) walk.vel.addScaledVector(f, acc);
      if (k.has('s') || k.has('arrowdown')) walk.vel.addScaledVector(f, -acc);
      if (k.has('a') || k.has('arrowleft')) walk.vel.addScaledVector(rgt, -acc);
      if (k.has('d') || k.has('arrowright')) walk.vel.addScaledVector(rgt, acc);
      walk.vel.multiplyScalar(Math.pow(0.04, dt));
      camPos.addScaledVector(walk.vel, dt * 2.2);
      camPos.x = THREE.MathUtils.clamp(camPos.x, -3.9, 3.9);
      camPos.z = THREE.MathUtils.clamp(camPos.z, HALL.zMin + 1.4, HALL.zMax - 0.8);
      camPos.y = 1.65; camTgt.copy(camPos).add(lookDir());
    }

    if (state.mode !== 'orbit') {
      mouseS.lerp(mouse, 1 - Math.pow(0.02, dt));
      camera.position.copy(camPos);
      if (state.mode === 'tour' && !reduce) { camera.position.x += mouseS.x * 0.12; camera.position.y -= mouseS.y * 0.05; }
      camera.lookAt(camTgt);
    }
    camera.updateMatrixWorld();
    reportScreen();
    draw(dt);
    requestAnimationFrame(frame);
  }

  const stationView = (p) => ({ pos: posCurve.getPoint(p), target: tgtCurve.getPoint(p) });

  // ---- About: turn to the door, walk out onto the road, turn round and look at the shop ----
  const aboutAt = { pos: new V3(), target: new V3() };
  function aboutView() {
    const portrait = camera.aspect < 1;
    // phones are narrow: stand further back so the whole signboard fits
    return { pos: new V3(0, portrait ? 1.75 : 1.9, portrait ? 25.7 : 24.2), target: new V3(0, portrait ? 4.0 : 4.1, HALL.zMax + 0.3) };
  }
  // BytBeta tower across the road (front face at the far kerb + 2.4 m)
  function companyView() {
    const portrait = camera.aspect < 1, zb = HALL.zMax + 0.25 + 27.4;
    // walk a little way along the road towards it, so the tower is seen slightly from the side
    return { pos: new V3(BYTBETA_X * (portrait ? 0.8 : 0.62), portrait ? 1.7 : 1.8, portrait ? 15.6 : 16.6), target: new V3(BYTBETA_X, portrait ? 11.4 : 11.2, zb) };
  }
  const yawOf = (d) => Math.atan2(d.x, d.z);
  // turn on the spot (and drift to a new spot), sweeping yaw and pitch so it reads as a head turn
  function turnTo(view, dur, done) {
    const p0 = camPos.clone(), d0 = camTgt.clone().sub(camPos), dist0 = d0.length(); d0.normalize();
    const d1 = view.target.clone().sub(view.pos), dist1 = d1.length(); d1.normalize();
    const y0 = yawOf(d0), p0a = Math.asin(THREE.MathUtils.clamp(d0.y, -1, 1));
    let y1 = yawOf(d1); const p1 = Math.asin(THREE.MathUtils.clamp(d1.y, -1, 1));
    while (y1 - y0 > Math.PI) y1 -= TAU; while (y1 - y0 < -Math.PI) y1 += TAU;
    tween = { t: 0, dur, done, fn: (ts) => {
      const k = easeWalk(Math.min(1, ts / dur));
      camPos.lerpVectors(p0, view.pos, k);
      camTgt.copy(camPos).addScaledVector(dirOf(THREE.MathUtils.lerp(y0, y1, k), THREE.MathUtils.lerp(p0a, p1, k)), THREE.MathUtils.lerp(dist0, dist1, k));
    } };
  }
  const dirOf = (yaw, pitch) => new V3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  function walkOut(done) {
    const start = camPos.clone(), d0 = camTgt.clone().sub(camPos).normalize();
    let yaw0 = yawOf(d0); const pitch0 = Math.asin(THREE.MathUtils.clamp(d0.y, -1, 1));
    if (yaw0 < 0) yaw0 += TAU; // turn round to face the door (yaw 0 / 2π) the short way
    const yawDoor = yaw0 > Math.PI ? TAU : 0;
    const out = new THREE.CatmullRomCurve3([start, new V3(0, 1.62, Math.max(start.z + 0.8, 11.4)), new V3(0, 1.62, HALL.zMax + 1.2), new V3(0, 1.62, HALL.zMax + 5.2), new V3(0, 1.66, HALL.zMax + 7.9)], false, 'centripetal', 0.5);
    const len = out.getLength(), end = aboutView();
    const dEnd = end.target.clone().sub(end.pos), distEnd = dEnd.length(); dEnd.normalize();
    const pitchEnd = Math.asin(dEnd.y);
    const T1 = 1.3, T2 = T1 + THREE.MathUtils.clamp(len / 2.1, 3.2, 6.5), T3 = T2 + 3.0;
    const from3 = out.getPointAt(1);
    tween = { t: 0, dur: T3, done, fn: (ts) => {
      if (ts < T1) { // 1. turn round towards the door
        const k = easeWalk(ts / T1);
        camPos.copy(start);
        camTgt.copy(start).addScaledVector(dirOf(THREE.MathUtils.lerp(yaw0, yawDoor, k), THREE.MathUtils.lerp(pitch0, 0, k)), 3);
      } else if (ts < T2) { // 2. walk out through the door and across the pavement
        const k = easeWalk((ts - T1) / (T2 - T1));
        out.getPointAt(k, camPos);
        camPos.y += Math.sin(k * len * 3.6) * 0.012 * Math.sin(Math.PI * k);
        camTgt.copy(camPos).addScaledVector(dirOf(0, -0.02), 3);
      } else { // 3. step back across the road while turning round to face the shop
        const k = easeWalk(Math.min(1, (ts - T2) / (T3 - T2)));
        camPos.lerpVectors(from3, end.pos, k);
        const yaw = THREE.MathUtils.lerp(0, Math.PI, k), pitch = THREE.MathUtils.lerp(-0.02, pitchEnd, k);
        camTgt.copy(camPos).addScaledVector(dirOf(yaw, pitch), THREE.MathUtils.lerp(3, distEnd, k));
      }
    } };
  }
  // doors swing open when someone comes near them (inside or out)
  {
    let open = 0;
    updaters.push((t, dt) => {
      const want = camPos.z > HALL.zMax - 2.0 && Math.abs(camPos.x) < 3 ? 1 : 0;
      open += THREE.MathUtils.clamp(want - open, -dt * 0.9, dt * 1.4);
      const a = smooth01(0, 1, open) * 1.3;
      for (const d of doorLeaves) d.hinge.rotation.y = d.s * a;
    });
  }
  const leaveModes = () => { if (state.mode === 'orbit') { orbit.enabled = false; orbit.autoRotate = false; } };

  const closeScreen = () => { scr.want = 0; scr.pending = null; };
  const api = {
    stations: STATIONS,
    /** Fly to a station's saleswoman; the product screen rises beside her on arrival. */
    present(id) {
      const v = presView(id);
      if (!v) return Promise.resolve();
      leaveModes(); closeScreen();
      for (const f of Object.values(faces)) f.talking = false;
      state.station = id; state.mode = 'transition'; canvas.style.cursor = 'default';
      return new Promise((resolve) => walkTo(v, () => {
        state.mode = 'present';
        const now = presView(id); camPos.copy(now.pos); camTgt.copy(now.target); // the window may have changed shape mid-flight
        scr.pending = { center: v.center, n: v.n };
        resolve();
      }));
    },
    /** Back to the entrance view. */
    home() {
      closeScreen(); leaveModes();
      for (const f of Object.values(faces)) f.talking = false;
      state.station = null;
      tour.cur = tour.target = 0; tour.vel.v = 0; tour.snapped = true;
      state.mode = 'transition'; canvas.style.cursor = 'default';
      return new Promise((resolve) => {
        const go = () => walkTo(stationView(0), () => { state.mode = 'tour'; tour.station = -1; resolve(); });
        if (camPos.z > HALL.zMax + 3 && camTgt.z > camPos.z) turnTo(aboutView(), 2.2, go); else go(); // out on the road facing away: turn round first
      });
    },
    /** Walk out of the shop and look at it from the road (About). */
    about() {
      closeScreen(); leaveModes();
      for (const f of Object.values(faces)) f.talking = false;
      state.station = null; state.mode = 'transition'; canvas.style.cursor = 'default';
      const outside = camPos.z > HALL.zMax;
      return new Promise((resolve) => {
        const go = () => walkOut(() => { const v = aboutView(); aboutAt.pos.copy(v.pos); aboutAt.target.copy(v.target); state.mode = 'about'; resolve(); });
        if (outside) { const v = aboutView(); turnTo(v, 2.6, () => { aboutAt.pos.copy(v.pos); aboutAt.target.copy(v.target); state.mode = 'about'; resolve(); }); }
        else if (camPos.distanceTo(stationView(0).pos) > 1.2) walkTo(stationView(0), go); // first back to the entrance
        else go();
      });
    },
    /** From the road, turn round to the BytBeta tower across the street. */
    company() {
      closeScreen(); leaveModes();
      state.station = null; state.mode = 'transition'; canvas.style.cursor = 'default';
      const v = companyView();
      return new Promise((resolve) => turnTo(v, 3.6, () => { aboutAt.pos.copy(v.pos); aboutAt.target.copy(v.target); state.mode = 'company'; resolve(); }));
    },
    talk(id, on) { if (faces[id]) faces[id].talking = on; },
    /** The saleswoman glances at the screen for a moment. */
    glance(id, ms = 1400) {
      const f = faces[id]; if (!f) return;
      f.glanceAt = screen.position.clone(); f.glanceUntil = performance.now() + ms;
    },
    get station() { return state.station; },
    goTo(id) { if (id === 'home') api.home(); else api.present(id); },
    reset() { api.home(); },
    setExplore(on) {
      if (!on) { api.reset(); return; }
      leaveModes(); closeScreen(); state.mode = 'transition';
      flyTo({ pos: camPos.clone().setY(1.65), target: camTgt.clone() }, 0.6, enterExplore);
    },
    set360(on) {
      if (!on) { api.reset(); return; }
      leaveModes(); closeScreen();
      const st = STATIONS.find((s) => s.id === state.station) || STATIONS[0];
      const tg = new V3(...st.orbit.target), az = st.orbit.az;
      const start = az === null ? new V3(tg.x + 1.6, 1.6, tg.z + 2.6) : new V3(tg.x + Math.sin(az) * 2.8, 1.6, tg.z + Math.cos(az) * 2.8);
      orbitLimited = az !== null;
      orbit.minAzimuthAngle = orbitLimited ? az - 1.15 : -Infinity;
      orbit.maxAzimuthAngle = orbitLimited ? az + 1.15 : Infinity;
      orbit.maxDistance = az === null ? 4.5 : 3.2;
      state.mode = 'transition';
      flyTo({ pos: start, target: tg }, 1.3, () => {
        camera.position.copy(camPos); orbit.target.copy(tg);
        orbit.enabled = true; orbit.autoRotate = true; state.mode = 'orbit'; canvas.style.cursor = 'grab';
      });
    },
    get mode() { return state.mode; },
  };

  camera.position.copy(camPos); camera.lookAt(camTgt);
  draw(0);
  markBuilt();
  onProgress(1);
  notifyTour();
  requestAnimationFrame(frame);
  return api;
}
