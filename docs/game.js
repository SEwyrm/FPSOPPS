// FPS OPPS — client (Three.js). Le serveur est autoritaire pour les manches, les morts et les scores.
import * as THREE from 'three';
import { MAPS, WEAPONS } from './shared/maps.js?v=fps3';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createGameCore } from './shared/game-core.js?v=fps3';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const EYE = 1.6, PH = 1.75, RAD = 0.35;
const GRAV = 24, JUMP = 8.5;
const SEND_EVERY = 90;           // ms entre deux envois de position
const PICK_RANGE2 = 9;           // 3 m au carré
const PALETTE = [0xe06c75, 0x61afef, 0x98c379, 0xe5c07b];
const GUN_POS = [0.2, -0.24, -0.4];
const GUN_SIZE = { pistol: [0.12, 0.16, 0.4], smg: [0.13, 0.14, 0.55], shotgun: [0.16, 0.14, 0.8], sniper: [0.1, 0.12, 1.0] };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const freshPistol = () => ({ weapon: 'pistol', mag: WEAPONS.pistol.mag, res: WEAPONS.pistol.reserve });
const dirOf = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

// ---------- État ----------
let myId = null, myName = 'Joueur', roomCode = null;
let phase = 'menu';              // menu | lobby | play | between | end
let lobbyPlayers = [];
let builtMapIdx = -1;
let roundEndsAt = 0;
let myKills = 0, oppKills = 0;
let chatOpen = false;
let mapBoxes = [], activeBoxes = [];
let available = new Map();       // id arme -> disponible
let spotDefs = [];
let gunKick = 0;
let bannerTimer = null;
const keys = {};
const touchMove = { x: 0, y: 0 };
let touchMode = matchMedia('(pointer:coarse)').matches || window.innerWidth < 800;
let lookPointer = null, lastLookX = 0, lastLookY = 0;
const remotes = new Map();
const spotMeshes = new Map();

const me = {
  pos: [0, 0, 0], vy: 0, stepDist: 0, yaw: 0, pitch: 0, hp: 100, alive: true, onGround: false, moving: false,
  slots: [null, null], active: 0, reloadSlot: null, reloadEnd: 0, lastShot: 0, wantFire: false, hurt: 0,
};

// ---------- Interface ----------
const sendMsg = (o) => { if (link && link.isOpen()) link.send(JSON.stringify(o)); };

function showOnly(id) {
  for (const el of ['menu', 'lobby', 'hud', 'endscreen']) $(el).classList.toggle('hidden', el !== id);
}

function banner(text, ms = 2500) {
  const el = $('banner');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function feed(html) {
  const d = document.createElement('div');
  d.className = 'fl';
  d.innerHTML = html;
  $('feed').prepend(d);
  setTimeout(() => d.remove(), 6000);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
}

function chatLine(name, text) {
  const d = document.createElement('div');
  d.innerHTML = `<b>${esc(name)}</b> : ${esc(text)}`;
  $('chatLog').appendChild(d);
  while ($('chatLog').children.length > 30) $('chatLog').firstChild.remove();
}

function scoreTable(list) {
  return `<table><tr><th>Joueur</th><th>Éliminations</th></tr>${list
    .map((s) => `<tr><td>${esc(s.name)}${s.id === myId ? ' (toi)' : ''}</td><td>${s.kills}</td></tr>`)
    .join('')}</table>`;
}

function renderLobby() {
  $('code').textContent = roomCode || '';
  $('link').value = `${location.origin}${location.pathname}?room=${roomCode}`;
  $('players').innerHTML = lobbyPlayers
    .map((p) => `<li>${esc(p.name)}${p.id === myId ? ' (toi)' : ''} ${p.ready ? '✅ prêt' : '…'}</li>`)
    .join('');
  const mine = lobbyPlayers.find((p) => p.id === myId);
  $('ready').textContent = mine && mine.ready ? 'Annuler' : 'Prêt';
  $('status').textContent = lobbyPlayers.length < 2
    ? "En attente d'un 2e joueur… envoie-lui le lien !"
    : 'Quand vous êtes prêts tous les deux, la partie démarre.';
}

function leaveToLobby() {
  phase = 'lobby';
  roundEndsAt = 0;
  if (builtMapIdx >= 0) setMode();
  me.wantFire = false;
  document.exitPointerLock();
  chatOpen = false;
  $('chatInput').classList.add('hidden');
  available = new Map();
  refreshSpots();
  showOnly('lobby');
  renderLobby();
}

const nameOf = (id) => (lobbyPlayers.find((p) => p.id === id) || {}).name || '?';

// ---------- Rendu ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !touchMode, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, touchMode ? 1.25 : 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.setSize(window.innerWidth, window.innerHeight);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 1000);
camera.rotation.order = 'YXZ';
scene.add(camera);
const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 1.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(20, 40, 10);
scene.add(sun);
// Position latérale de l'arme : plus au centre sur un écran étroit (téléphone en portrait)
let gunX = GUN_POS[0];
function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  gunX = camera.aspect < 1 ? 0.1 : GUN_POS[0];
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
// ---------- Textures procédurales de la maison ----------
const TEX_CACHE = {};
function canvasTex(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); draw(g, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function grime(g, s, alpha) {
  for (let i = 0; i < s * s * 0.06; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * alpha})`;
    g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
}
const TEXTURES = {
  wallpaper: () => canvasTex((g, s) => {
    g.fillStyle = '#6a5040'; g.fillRect(0, 0, s, s);
    for (const [x, y] of [[64, 64], [192, 64], [64, 192], [192, 192]]) {
      g.fillStyle = 'rgba(40,22,14,0.8)'; g.beginPath(); g.ellipse(x, y, 26, 40, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(20,10,6,0.9)'; g.lineWidth = 3; g.stroke();
      g.fillStyle = 'rgba(150,110,80,0.55)'; g.beginPath(); g.ellipse(x, y, 10, 18, 0, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = 'rgba(30,18,12,0.7)'; g.beginPath(); g.arc(0, 0, 8, 0, Math.PI * 2); g.fill();
    // Papier décollé : zones plus claires, usure
    g.fillStyle = 'rgba(210,190,170,0.12)'; g.fillRect(150, 20, 60, 90);
    grime(g, s, 0.3);
  }),
  wainscot: () => canvasTex((g, s) => {
    g.fillStyle = '#4a2c1d'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 32) {
      g.fillStyle = `hsl(20,35%,${17 + Math.random() * 7}%)`; g.fillRect(x + 2, 0, 28, s);
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x, 0, 2, s);
    }
    grime(g, s, 0.35);
  }),
  planks: () => canvasTex((g, s) => {
    for (let y = 0; y < s; y += 32) {
      g.fillStyle = `hsl(20,38%,${15 + Math.random() * 8}%)`; g.fillRect(0, y, s, 32);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, y, s, 2);
      for (let i = 0; i < 5; i++) { g.strokeStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); const yy = y + Math.random() * 32; g.moveTo(0, yy); g.lineTo(s, yy + (Math.random() - 0.5) * 4); g.stroke(); }
    }
    grime(g, s, 0.35);
  }),
  tiles: () => canvasTex((g, s) => {
    g.fillStyle = '#6f6a5e'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < s; i += 64) { g.fillStyle = 'rgba(20,18,14,0.8)'; g.fillRect(i, 0, 3, s); g.fillRect(0, i, s, 3); }
    grime(g, s, 0.4);
  }),
  plaster: () => canvasTex((g, s) => {
    g.fillStyle = '#8c8176'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * s, Math.random() * s, 40, 40); }
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) { g.beginPath(); let x = Math.random() * s, y = Math.random() * s; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 30; y += (Math.random() - 0.5) * 30; g.lineTo(x, y); } g.stroke(); }
    grime(g, s, 0.4);
  }),
};
// Vraies textures (licence MIT, three.js examples) : parquet et brique
const FILE_TEX = { hardwood: 'textures/hardwood2_diffuse.jpg', brick: 'textures/brick_diffuse.jpg' };
function texFor(kind) {
  if (!TEX_CACHE[kind]) {
    if (FILE_TEX[kind]) {
      const t = new THREE.TextureLoader().load(FILE_TEX[kind]);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
      TEX_CACHE[kind] = t;
    } else {
      TEX_CACHE[kind] = TEXTURES[kind]();
    }
  }
  return TEX_CACHE[kind];
}
// Regroupe les boîtes par matériau : quelques meshes au lieu de centaines (indispensable sur mobile)
function addBatched(group, list) {
  const batches = new Map();
  for (const b of list) {
    const key = `${b.tex || ''}|${b.c}`;
    if (!batches.has(key)) batches.set(key, []);
    const geo = boxGeo.clone();
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...b.p), new THREE.Quaternion(), new THREE.Vector3(...b.s)));
    if (b.tex) {
      const uv = geo.attributes.uv, ru = Math.max(b.s[0], b.s[2]) / 1.2, rv = b.s[1] / 1.2;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
    }
    batches.get(key).push({ geo, b });
  }
  for (const items of batches.values()) {
    const { b } = items[0];
    const geometry = mergeGeometries(items.map((i) => i.geo), false);
    const mat = b.tex
      ? new THREE.MeshStandardMaterial({ color: b.c, map: texFor(b.tex), roughness: 0.9 })
      : new THREE.MeshStandardMaterial({ color: b.c, roughness: 0.9 });
    group.add(new THREE.Mesh(geometry, mat));
  }
}

// Tache de sang : silhouette transparente, coulures sombres
function bloodTex(seed) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 320;
  const g = c.getContext('2d'); let n = seed * 17;
  const rand = () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
  g.fillStyle = 'rgba(92,0,5,0.95)';
  g.beginPath(); g.ellipse(128, 60, 46 + rand() * 30, 32 + rand() * 16, rand() * 0.5, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 11; i++) {
    const sx = 60 + rand() * 140, sy = 80 + rand() * 20, len = 70 + rand() * 180;
    g.strokeStyle = `rgba(${105 + Math.floor(rand() * 30)},3,8,0.95)`;
    g.lineWidth = 5 + rand() * 11; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sx, sy); g.bezierCurveTo(sx - 6, sy + len * 0.3, sx + 8, sy + len * 0.7, sx + (rand() - 0.5) * 16, sy + len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function addBox(group, b) {
  let mat;
  if (b.tex) {
    const t = texFor(b.tex).clone();
    t.repeat.set(Math.max(b.s[0], b.s[2]) / 1.2, b.s[1] / 1.2);
    t.needsUpdate = true;
    mat = new THREE.MeshStandardMaterial({ color: b.c, map: t, roughness: 0.9 });
  } else {
    mat = new THREE.MeshStandardMaterial({ color: b.c, roughness: 0.9 });
  }
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(b.s[0], b.s[1], b.s[2]);
  m.position.set(b.p[0], b.p[1], b.p[2]);
  group.add(m);
}
const toAABB = (b) => ({
  minx: b.p[0] - b.s[0] / 2, maxx: b.p[0] + b.s[0] / 2,
  miny: b.p[1] - b.s[1] / 2, maxy: b.p[1] + b.s[1] / 2,
  minz: b.p[2] - b.s[2] / 2, maxz: b.p[2] + b.s[2] / 2,
});

// Carte courante
let mapGroup = null;
// Coffre d'arme : caisse métallique avec une bande de couleur selon l'arme
function makeCrate(w) {
  const c = WEAPONS[w.weapon].color;
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0x3b4236, roughness: 0.7, metalness: 0.35 }));
  body.position.y = 0.3;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.08, 0.64), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6 }));
  band.position.y = 0.52;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.62), new THREE.MeshStandardMaterial({ color: 0x2a3026, roughness: 0.6, metalness: 0.4 }));
  lid.position.y = 0.61;
  g.add(body, band, lid);
  g.position.set(w.pos[0], 0, w.pos[2]);
  return g;
}

function buildMap(idx) {
  const map = MAPS[idx];
  if (mapGroup) {
    scene.remove(mapGroup);
    mapGroup.traverse((o) => { if (o.material) o.material.dispose(); });
  }
  mapGroup = new THREE.Group();
  const size = map.size || 64;
  const sizeX = map.sizeX || size, sizeZ = map.sizeZ || size;
  const floorTex = map.floorTex ? texFor(map.floorTex).clone() : null;
  if (floorTex) { floorTex.repeat.set(sizeX / 3, sizeZ / 3); floorTex.needsUpdate = true; }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeZ), new THREE.MeshStandardMaterial({ color: map.floor, map: floorTex, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  mapGroup.add(floor);
  if (map.ceiling) {
    const roofTex = map.ceilingTex ? texFor(map.ceilingTex).clone() : null;
    if (roofTex) { roofTex.repeat.set(sizeX / 4, sizeZ / 4); roofTex.needsUpdate = true; }
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeZ), new THREE.MeshStandardMaterial({ color: 0x17120e, map: roofTex, roughness: 1, side: THREE.DoubleSide }));
    roof.rotation.x = Math.PI / 2;
    roof.position.y = map.ceiling;
    mapGroup.add(roof);
  }
  // Lampes d'ambiance : seules sources de lumière dans la maison
  for (const [x, y, z] of map.lamps || []) {
    const l = new THREE.PointLight(map.lampColor || 0xffc27a, map.lampIntensity || 22, 30, 1.3);
    l.position.set(x, y, z);
    mapGroup.add(l);
  }
  addBatched(mapGroup, map.boxes);
  addBatched(mapGroup, map.decor || []);
  for (const d of map.decals || []) {
    const mat = new THREE.MeshStandardMaterial({ map: bloodTex(d.seed), transparent: true, alphaTest: 0.05, roughness: 0.5, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), mat);
    m.position.set(d.x, d.y, d.z); m.rotation.y = d.ry; m.renderOrder = 2;
    mapGroup.add(m);
  }

  // Décor architectural spécifique : complexe de bureaux CELLULE9A.
  if (map.id === 'cellule9a') {
    const mat = (color, roughness = 0.82, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const add = (geo, material, x, y, z, parent = mapGroup) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    // Faux plafond modulaire et dalles de sol, pour donner une vraie échelle intérieure.
    add(new THREE.PlaneGeometry(60, 60), mat(0x9ca39b), 0, 4.35, 0).rotation.x = Math.PI / 2;
    const tileMat = mat(0x666e68);
    for (let x = -28; x <= 28; x += 4) {
      add(new THREE.BoxGeometry(0.035, 0.025, 60), tileMat, x, 0.025, 0);
    }
    for (let z = -28; z <= 28; z += 4) {
      add(new THREE.BoxGeometry(60, 0.025, 0.035), tileMat, 0, 0.025, z);
    }
    const deskTop = mat(0x756e60), metal = mat(0x424b4a, 0.55, 0.55);
    const screen = mat(0x172b30, 0.35, 0.2), paper = mat(0xd0cfc2);
    const cabinet = mat(0x737b75), chairMat = mat(0x343d3d);
    function desk(x, z, rot = 0) {
      const g = new THREE.Group();
      g.position.set(x, 0, z); g.rotation.y = rot;
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.13, 1.35), deskTop);
      top.position.y = 0.82; g.add(top);
      for (const sx of [-1.15, 1.15]) for (const sz of [-0.48, 0.48]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.8, 0.09), metal);
        leg.position.set(sx, 0.4, sz); g.add(leg);
      }
      const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.09), screen);
      monitor.position.set(0, 1.22, -0.36); g.add(monitor);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.23, 0.12), metal);
      stand.position.set(0, 1.02, -0.36); g.add(stand);
      const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.035, 0.24), metal);
      keyboard.position.set(0, 0.91, 0.2); g.add(keyboard);
      const sheets = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.3), paper);
      sheets.position.set(0.83, 0.91, 0.25); g.add(sheets);
      mapGroup.add(g);
      const seat = add(new THREE.BoxGeometry(0.65, 0.16, 0.65), chairMat, x, 0.55, z + 1.15);
      const back = add(new THREE.BoxGeometry(0.65, 0.8, 0.12), chairMat, x, 0.95, z + 1.42);
      seat.rotation.y = back.rotation.y = rot;
    }
    desk(-20, -4, Math.PI / 2); desk(20, 4, -Math.PI / 2);
    desk(-5, 7, Math.PI); desk(5, -7, 0);
    // Classeurs métalliques, tiroirs et panneaux d'affichage.
    for (const [x, z] of [[-25, 8], [25, -8], [-17, 18], [17, -18]]) {
      add(new THREE.BoxGeometry(1.45, 2.25, 0.85), cabinet, x, 1.12, z);
      for (let y = 0.45; y < 2; y += 0.48) {
        add(new THREE.BoxGeometry(1.28, 0.025, 0.035), metal, x, y, z + 0.445);
        add(new THREE.BoxGeometry(0.18, 0.045, 0.045), metal, x, y + 0.18, z + 0.47);
      }
    }
    for (const [x, z, rot] of [[-11.35, -20, 0], [11.35, 20, Math.PI]]) {
      const board = add(new THREE.BoxGeometry(3.2, 1.45, 0.12), mat(0x59645f), x, 2.25, z);
      board.rotation.y = rot;
      for (let i = 0; i < 6; i++) {
        const note = add(new THREE.BoxGeometry(0.32, 0.28, 0.035), mat([0xc4b77a,0xb7c4b5,0xc3a7a0][i%3]), x - 1.1 + (i%3)*0.82, 2.1 + Math.floor(i/3)*0.48, z + (rot ? -0.09 : 0.09));
        note.rotation.y = rot;
      }
    }
    // Néons au plafond : lumière froide et zones d'ombre.
    for (const [x, z] of [[-20,-20],[0,-20],[20,-20],[-20,0],[0,0],[20,0],[-20,20],[0,20],[20,20]]) {
      const panel = add(new THREE.BoxGeometry(2.3, 0.08, 0.65), mat(0xe4e9dc, 0.35), x, 4.22, z);
      const glow = new THREE.PointLight(0xd9e8dc, 0.48, 11);
      glow.position.set(x, 3.95, z); mapGroup.add(glow);
    }
    // Portes de service et plaques numérotées.
    for (const [x, z, rot, label] of [[-12.5,-8,Math.PI/2,'B-04'],[12.5,8,-Math.PI/2,'A-12'],[-21,4,0,'ARCHIVES'],[21,-4,Math.PI,'SECURITE']]) {
      const door = add(new THREE.BoxGeometry(0.12, 2.7, 1.45), mat(0x59635f), x, 1.35, z);
      door.rotation.y = rot;
      const handle = add(new THREE.BoxGeometry(0.06, 0.08, 0.05), mat(0xc0b78e,0.3,0.7), x + Math.cos(rot)*0.1, 1.25, z + Math.sin(rot)*0.1);
      handle.rotation.y = rot;
      const sign = add(new THREE.BoxGeometry(0.65, 0.24, 0.07), mat(0x263432), x, 2.95, z);
      sign.rotation.y = rot;
    }
  }

  spotMeshes.clear();
  spotDefs = map.weapons;
  for (const w of map.weapons) {
    const mesh = makeCrate(w);
    mapGroup.add(mesh);
    spotMeshes.set(w.id, mesh);
  }
  scene.add(mapGroup);
  mapBoxes = map.boxes.map(toAABB);
  builtMapIdx = idx;
}

function setMode() {
  activeBoxes = mapBoxes;
  const map = MAPS[builtMapIdx];
  scene.background = new THREE.Color(map.bg);
  scene.fog = new THREE.Fog(map.bg, ...(map.fog || [35, 130]));
  // Ambiance sonore : seulement dans la maison
  if (MAPS[builtMapIdx]?.id === 'maison') { audioReady(); startAmbience(); } else stopAmbience();
  // Éclairage : lumière générale par défaut, ambiance rouge propre à la maison
  const m = MAPS[builtMapIdx];
  hemi.color.set(m?.hemi?.color ?? 0xffffff);
  hemi.groundColor.set(m?.hemi?.ground ?? 0x445566);
  hemi.intensity = m?.hemi?.intensity ?? 1.7;
  sun.intensity = m ? (m.sun ?? 1.6) : 1.6;
}

function renderScoreboard() {
  const rows = lobbyPlayers.map((p) => `<tr><td>${esc(p.name)}${p.id === myId ? ' (toi)' : ''}</td><td>${p.id === myId ? myKills : oppKills}</td></tr>`).join('');
  $('scoreboard').innerHTML = `<h3>Scores · Manche ${roundInfoText()}</h3><table><tr><th>Joueur</th><th>Éliminations</th></tr>${rows}</table>`;
}
const roundInfoText = () => $('round').textContent.replace('Manche ', '');

function refreshSpots() {
  for (const [id, mesh] of spotMeshes) mesh.visible = !!available.get(id);
}

// Adversaires
// Personnage glTF libre (Soldier, three.js examples, MIT) : animé Idle / Run
let characterGltf = null;
const REMOTE_HEIGHT = 1.6;
const characterReady = new Promise((resolve) => {
  new GLTFLoader().load('models/Soldier.glb', (g) => { characterGltf = g; resolve(); }, undefined, () => resolve());
});
characterReady.then(() => remotes.forEach((r) => attachCharacter(r)));
function attachCharacter(r) {
  if (!characterGltf || r.model) return;
  const model = SkeletonUtils.clone(characterGltf.scene);
  model.rotation.y = 0; // le modèle Soldier regarde vers -Z, comme l'avant du jeu (yaw = 0)
  r.group.clear();
  r.group.add(model);
  model.traverse((o) => { if (!r.hand && /RightHand$/.test(o.name)) r.hand = o; });
  // Taille fixe : on mesure le modèle à l'échelle 1 puis on le règle sur REMOTE_HEIGHT
  model.updateMatrixWorld(true);
  const h0 = new THREE.Box3().setFromObject(model);
  model.scale.setScalar(REMOTE_HEIGHT / Math.max(0.01, h0.max.y - h0.min.y));
  model.updateMatrixWorld(true);
  const h1 = new THREE.Box3().setFromObject(model);
  model.position.y = -(h1.min.y - r.group.position.y); // pieds posés au sol
  r.modelScale = model.scale.x;
  r.model = model;
  r.mixer = new THREE.AnimationMixer(model);
  r.actions = {};
  for (const clip of characterGltf.animations) {
    // Pas de mouvement de racine dans l'animation : la position vient du serveur
    clip.tracks = clip.tracks.filter((t) => !/Hips\.position$/.test(t.name));
    r.actions[clip.name] = r.mixer.clipAction(clip);
  }
  r.current = null;
  playAnim(r, 'Idle');
  if (r.weapon) setRemoteWeapon(r, r.weapon);
}
// Réglage de la prise en main de l'arme adverse (position et rotation dans la main)
const REMOTE_GUN_POS = [0, 0, 0];
function setRemoteWeapon(r, weapon) {
  r.weapon = weapon;
  if (!r.hand || !WEAPONS[weapon]) return;
  if (r.gun) r.hand.remove(r.gun);
  const gun = makeGunModel(weapon);
  gun.scale.setScalar(1.35 / r.modelScale); // un peu plus gros que nature : lisible à distance sur mobile
  gun.position.set(...REMOTE_GUN_POS);
  r.hand.add(gun);
  r.gun = gun;
  // Le canon suit l'orientation du personnage (vers l'avant), quelle que soit la rotation de la main
  r.group.updateMatrixWorld(true);
  const handQ = r.hand.getWorldQuaternion(new THREE.Quaternion());
  const groupQ = r.group.getWorldQuaternion(new THREE.Quaternion());
  gun.quaternion.copy(handQ.invert().multiply(groupQ));
}
function playAnim(r, name) {
  const key = Object.keys(r.actions || {}).find((k) => k.toLowerCase().includes(name.toLowerCase()));
  if (!key || r.current === key) return;
  const next = r.actions[key];
  next.reset().fadeIn(0.2).play();
  if (r.current) r.actions[r.current].fadeOut(0.2);
  r.current = key;
}
function ensureRemote(id) {
  let r = remotes.get(id);
  if (r) return r;
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.4, 0.5), new THREE.MeshStandardMaterial({ color: PALETTE[remotes.size % PALETTE.length] }));
  body.position.y = 0.9;
  group.add(body);
  scene.add(group);
  r = { group, target: [0, 0, 0], yaw: 0, fresh: true, last: null };
  remotes.set(id, r);
  attachCharacter(r);
  return r;
}
function remoteBox(r) {
  const p = r.group.position;
  return { minx: p.x - 0.35, maxx: p.x + 0.35, miny: p.y, maxy: p.y + REMOTE_HEIGHT, minz: p.z - 0.35, maxz: p.z + 0.35 };
}

// Arme en main (vue première personne)
const gunRoot = new THREE.Group();
camera.add(gunRoot);
const GUN_TIP = { pistol: -0.33, smg: -1.0, shotgun: -0.96, sniper: -1.0 };
const muzzle = new THREE.Mesh(
  new THREE.PlaneGeometry(0.3, 0.3),
  new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
);
const gunLight = new THREE.PointLight(0xfff2dd, 1.4, 2.5, 1.5);
gunLight.position.set(0.25, 0.1, -0.3);
camera.add(gunLight);
function gunParts(weapon, root) {
  const mat = (c, r = 0.45, m = 0.5) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const polymer = mat(0x2a2e33, 0.7, 0.1), steel = mat(0xa7aeb6, 0.3, 0.9), wood = mat(0x6a4426, 0.75, 0.05);
  const accent = mat(WEAPONS[weapon].color, 0.4, 0.4), dark = mat(0x111418, 0.2, 0.8);
  const P = (sx, sy, sz, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); o.position.set(x, y, z); root.add(o); return o; };
  const C = (r, len, x, y, z, m) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, z); root.add(o); return o; };
  switch (weapon) {
    case 'pistol':
      P(0.075, 0.1, 0.3, 0, 0, -0.16, polymer);
      P(0.07, 0.05, 0.28, 0, 0.06, -0.17, steel);
      P(0.065, 0.17, 0.08, 0, -0.12, -0.06, polymer);
      P(0.05, 0.06, 0.02, 0, -0.1, 0.0, accent);
      P(0.02, 0.03, 0.02, 0, 0.1, -0.02, steel);
      break;
    case 'smg':
      // Fusil d'assaut : récepteur, garde-main, canon, hausse, lunette, chargeur, crosse
      P(0.085, 0.13, 0.5, 0, 0, -0.26, polymer);
      P(0.07, 0.1, 0.24, 0, 0.0, -0.66, polymer);
      C(0.022, 0.2, 0, 0.02, -0.86, dark);
      P(0.04, 0.05, 0.1, 0, 0.02, -0.99, dark);
      P(0.1, 0.02, 0.12, 0, 0.1, -0.05, accent);
      P(0.06, 0.04, 0.22, 0, 0.09, -0.3, dark);
      C(0.03, 0.24, 0, 0.17, -0.2, dark);
      P(0.07, 0.25, 0.08, 0, -0.2, -0.22, dark);
      P(0.065, 0.2, 0.08, 0, -0.14, 0.01, polymer);
      P(0.085, 0.14, 0.42, 0, -0.01, 0.4, wood);
      P(0.085, 0.07, 0.09, 0, 0.06, 0.2, polymer);
      break;
    case 'shotgun':
      P(0.09, 0.12, 0.6, 0, 0, -0.32, polymer);
      C(0.035, 0.55, 0, 0.03, -0.68, steel);
      P(0.1, 0.08, 0.2, 0, -0.06, -0.52, wood);
      P(0.07, 0.14, 0.3, 0, -0.02, 0.1, wood);
      P(0.065, 0.16, 0.08, 0, -0.14, -0.1, polymer);
      break;
    case 'sniper':
      P(0.08, 0.12, 0.8, 0, 0, -0.4, polymer);
      C(0.03, 0.5, 0, 0.02, -0.75, steel);
      C(0.045, 0.3, 0, 0.11, -0.3, dark);
      P(0.07, 0.14, 0.35, 0, -0.01, 0.2, wood);
      P(0.06, 0.16, 0.08, 0, -0.14, -0.08, polymer);
      break;
  }
}
function buildGun(weapon) {
  while (gunRoot.children.length) gunRoot.remove(gunRoot.children[0]);
  gunParts(weapon, gunRoot);
  gunRoot.add(muzzle);
  muzzle.position.set(0, 0.02, GUN_TIP[weapon]);
  addArms(gunRoot, weapon);
}
// Bras (manches) et mains du joueur, dans l'espace de l'arme
function limb(a, b, r, m, root) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.9, d.length(), 10), m);
  mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  root.add(mesh);
  return mesh;
}
function addArms(root, weapon) {
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2c3129, roughness: 0.95 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.85 });
  const grip = [0.1, -0.2, 0.1];
  const fore = [-0.06, -0.12, GUN_TIP[weapon] * 0.6];
  limb([0.3, -0.42, 0.5], grip, 0.062, sleeve, root);
  limb([0.02, -0.52, 0.42], fore, 0.058, sleeve, root);
  for (const p of [grip, fore]) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), glove);
    s.position.set(...p);
    root.add(s);
  }
}
function makeGunModel(weapon) { const g = new THREE.Group(); gunParts(weapon, g); return g; }

const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.8 });
// Traînée de balle : fin cylindre lumineux, visible de loin (une ligne 1 px ne se voit pas)
const beamGeo = new THREE.CylinderGeometry(0.02, 0.02, 1, 5);
function tracer(from, dir, len, color = 0xffe08a, life = 90) {
  const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  const n = Math.min(len, 600);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false }));
  beam.scale.set(1, n, 1);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  beam.position.set(from[0] + d.x * n / 2, from[1] + d.y * n / 2, from[2] + d.z * n / 2);
  scene.add(beam);
  setTimeout(() => { scene.remove(beam); beam.material.dispose(); }, life);
}

// ---------- Géométrie et collisions ----------
function rayAABB(o, d, b) {
  let t0 = 0, t1 = Infinity;
  const mins = [b.minx, b.miny, b.minz], maxs = [b.maxx, b.maxy, b.maxz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return null;
    } else {
      let a = (mins[i] - o[i]) / d[i], c = (maxs[i] - o[i]) / d[i];
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, c);
      if (t0 > t1) return null;
    }
  }
  return t0;
}
function nearestHit(o, d, boxes, maxT) {
  let best = maxT;
  for (const b of boxes) {
    const t = rayAABB(o, d, b);
    if (t !== null && t < best) best = t;
  }
  return best;
}
function spreadDir(b, s) {
  const x = b[0] + (Math.random() * 2 - 1) * s;
  const y = b[1] + (Math.random() * 2 - 1) * s;
  const z = b[2] + (Math.random() * 2 - 1) * s;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

function blocked(x, y, z, boxes) {
  for (const b of boxes) {
    if (x + RAD > b.minx && x - RAD < b.maxx && z + RAD > b.minz && z - RAD < b.maxz
      && y + 0.5 < b.maxy && y + PH > b.miny) return true;
  }
  return false;
}
function moveH(pos, dx, dz, boxes) {
  if (!blocked(pos[0] + dx, pos[1], pos[2], boxes)) pos[0] += dx;
  if (!blocked(pos[0], pos[1], pos[2] + dz, boxes)) pos[2] += dz;
}
function groundAt(pos, boxes) {
  let g = 0;
  for (const b of boxes) {
    if (pos[0] + RAD > b.minx && pos[0] - RAD < b.maxx && pos[2] + RAD > b.minz && pos[2] - RAD < b.maxz
      && b.maxy <= pos[1] + 0.6 && b.maxy > g) g = b.maxy;
  }
  return g;
}

// ---------- Joueur local ----------
function spawnMe(s, yaw = Math.atan2(s[0], s[2])) {
  me.pos = [...s];
  me.vy = 0;
  me.yaw = yaw;
  me.pitch = 0;
  me.hp = 100;
  me.alive = true;
  me.hurt = 0;
  me.slots = [freshPistol(), null];
  me.active = 0;
  me.reloadSlot = null;
  me.wantFire = false;
  buildGun('pistol');
}

let drawT = 0;
function switchSlot(i) {
  if (!me.slots[i]) return;
  me.active = i;
  me.reloadSlot = null;
  buildGun(me.slots[i].weapon);
  drawT = 0.3;
}

function startReload() {
  const slot = me.slots[me.active];
  if (!slot || me.reloadSlot !== null) return;
  const w = WEAPONS[slot.weapon];
  if (slot.mag >= w.mag || slot.res <= 0) return;
  me.reloadSlot = me.active;
  me.reloadEnd = performance.now() + w.reload * 1000;
  reloadSound();
  sendMsg({ type: 'reload' });
}
function finishReload() {
  const slot = me.slots[me.reloadSlot];
  me.reloadSlot = null;
  if (!slot) return;
  const w = WEAPONS[slot.weapon];
  const take = Math.min(w.mag - slot.mag, slot.res);
  slot.mag += take;
  slot.res -= take;
}

// Audio procédural léger : aucun fichier externe requis.
let audioCtx = null;

// Ambiance de la maison : souffle de vent très léger et feutré, sans grincements ni sursauts
let ambience = null;
function startAmbience() {
  if (ambience || !audioCtx || audioCtx.state === 'closed') return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const ctx = audioCtx, t = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, t);
  master.gain.exponentialRampToValueAtTime(0.5, t + 5);
  master.connect(ctx.destination);
  // Souffle : bruit filtré grave, volume qui monte et descend très lentement
  const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 6; }
  const wind = ctx.createBufferSource(); wind.buffer = buf; wind.loop = true;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = 0.5;
  const wg = ctx.createGain(); wg.gain.value = 0.035;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05;
  const lfoAmp = ctx.createGain(); lfoAmp.gain.value = 0.012;
  lfo.connect(lfoAmp).connect(wg.gain); lfo.start();
  wind.connect(lp).connect(wg).connect(master); wind.start();
  ambience = {
    stop() {
      const n = ctx.currentTime;
      master.gain.cancelScheduledValues(n); master.gain.setValueAtTime(master.gain.value, n);
      master.gain.exponentialRampToValueAtTime(0.0001, n + 1);
      setTimeout(() => { wind.stop(); lfo.stop(); master.disconnect(); }, 1200);
    },
  };
}
function stopAmbience() { if (ambience) { ambience.stop(); ambience = null; } }
function audioReady() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx?.state === 'suspended') audioCtx.resume();
}
// Audio spatial : l'écouteur suit la caméra, les sons venant d'un adversaire sont atténués et placés
function listenerUpdate() {
  if (!audioCtx) return;
  const L = audioCtx.listener, f = dirOf(me.yaw, me.pitch);
  const x = me.pos[0], y = me.pos[1] + EYE, z = me.pos[2];
  if (L.positionX) {
    L.positionX.value = x; L.positionY.value = y; L.positionZ.value = z;
    L.forwardX.value = f[0]; L.forwardY.value = f[1]; L.forwardZ.value = f[2];
    L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
  } else {
    L.setPosition(x, y, z); L.setOrientation(f[0], f[1], f[2], 0, 1, 0);
  }
}
function spatialOut(pos) {
  const p = audioCtx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
  p.refDistance = 3; p.rolloffFactor = 1.1; p.maxDistance = 80;
  if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; }
  else p.setPosition(pos[0], pos[1], pos[2]);
  p.connect(audioCtx.destination);
  return p;
}
function footstepSound(pos) {
  audioReady();
  if (!audioCtx) return;
  const out = pos ? spatialOut(pos) : audioCtx.destination;
  const now = audioCtx.currentTime, len = Math.floor(audioCtx.sampleRate * 0.09);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const src = audioCtx.createBufferSource(), bp = audioCtx.createBiquadFilter(), g = audioCtx.createGain();
  src.buffer = buf;
  bp.type = 'bandpass'; bp.frequency.value = 260 + Math.random() * 200; bp.Q.value = 0.9;
  g.gain.value = pos ? 0.3 : 0.22;
  src.connect(bp).connect(g).connect(out);
  src.start(now);
}
function shotSound(weapon, pos = null) {
  audioReady();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const out = pos ? spatialOut(pos) : audioCtx.destination;
  const settings = { pistol: [150, 0.075], smg: [105, 0.055], shotgun: [72, 0.19], sniper: [58, 0.22] };
  const [freq, duration] = settings[weapon] || settings.pistol;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const filter = audioCtx.createBiquadFilter();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freq * 2.2, now);
  osc.frequency.exponentialRampToValueAtTime(freq, now + duration);
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1800, now);
  filter.frequency.exponentialRampToValueAtTime(240, now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.24, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(filter).connect(gain).connect(out);
  osc.start(now);
  osc.stop(now + duration + 0.01);
  // Claquement : bruit blanc court et filtré, ce qui donne le côté « détonation »
  const len = Math.floor(audioCtx.sampleRate * Math.min(0.12, duration + 0.04));
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const noise = audioCtx.createBufferSource(), nf = audioCtx.createBiquadFilter(), ng = audioCtx.createGain();
  noise.buffer = buf;
  nf.type = 'bandpass'; nf.frequency.value = weapon === 'sniper' || weapon === 'shotgun' ? 900 : 2200; nf.Q.value = 0.8;
  ng.gain.value = weapon === 'shotgun' || weapon === 'sniper' ? 0.9 : 0.5;
  noise.connect(nf).connect(ng).connect(out);
  noise.start(now);
}
function reloadSound(pos = null) {
  audioReady();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const out = pos ? spatialOut(pos) : audioCtx.destination;
  for (const [i, f] of [420, 260].entries()) {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, now + i * 0.12);
    g.gain.linearRampToValueAtTime(0.08, now + i * 0.12 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.09);
    o.connect(g).connect(out); o.start(now + i * 0.12); o.stop(now + i * 0.12 + 0.1);
  }
}
const muzzleLight = new THREE.PointLight(0xffb35c, 0, 5);
camera.add(muzzleLight);
muzzleLight.position.set(0.25, -0.12, -0.85);
let muzzleUntil = 0;

function fire(now) {
  const slot = me.slots[me.active];
  if (!slot || me.reloadSlot !== null) return;
  const w = WEAPONS[slot.weapon];
  if (now - me.lastShot < w.rate * 1000) return;
  if (slot.mag <= 0) { startReload(); return; }
  me.lastShot = now;
  slot.mag -= 1;
  if (!w.auto) me.wantFire = false;
  gunKick = 0.09;
  shotSound(slot.weapon);
  muzzleLight.intensity = 3.2;
  muzzleUntil = now + 55;

  const eye = [me.pos[0], me.pos[1] + EYE, me.pos[2]];
  const base = dirOf(me.yaw, me.pitch);
  const counts = new Map();
  let len = w.range, dir0 = base;
  for (let i = 0; i < w.pellets; i++) {
    const d = spreadDir(base, w.spread);
    let tBest = nearestHit(eye, d, activeBoxes, w.range);
    let who = null;
    for (const [id, r] of remotes) {
      const t = rayAABB(eye, d, remoteBox(r));
      if (t !== null && t < tBest) { tBest = t; who = id; }
    }
    if (who) counts.set(who, (counts.get(who) || 0) + 1);
    if (i === 0) { len = tBest; dir0 = d; }
  }
  tracer(eye, dir0, len, WEAPONS[slot.weapon].color);
  sendMsg({ type: 'shot', weapon: slot.weapon, d: dir0, len });
  if (counts.size) {
    const [id, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    sendMsg({ type: 'hit', target: id, weapon: slot.weapon, hits: n });
    $('crosshair').classList.add('hit');
    setTimeout(() => $('crosshair').classList.remove('hit'), 120);
  }
}

function nearestSpot() {
  let best = null, bestD = PICK_RANGE2;
  for (const w of spotDefs) {
    if (!available.get(w.id)) continue;
    const dx = w.pos[0] - me.pos[0], dz = w.pos[2] - me.pos[2];
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = w; }
  }
  return best;
}

function tryPickup() {
  if (phase !== 'play' || !me.alive) return;
  const w = nearestSpot();
  if (w) sendMsg({ type: 'pickup', id: w.id });
}

function updateLocal(dt, now) {
  const locked = document.pointerLockElement === canvas || touchMode;
  if (locked && !chatOpen && me.alive) {
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - touchMove.y;
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + touchMove.x;
    let mx = 0, mz = 0;
    if (f || s) {
      mx = -Math.sin(me.yaw) * f + Math.cos(me.yaw) * s;
      mz = -Math.cos(me.yaw) * f - Math.sin(me.yaw) * s;
      const len = Math.hypot(mx, mz);
      mx /= len;
      mz /= len;
    }
    me.moving = !!(f || s) && me.onGround;
    const speed = (keys.ShiftLeft || keys.ShiftRight) ? 8.5 : 5.5;
    moveH(me.pos, mx * speed * dt, mz * speed * dt, activeBoxes);
    if (me.moving) {
      me.stepDist += speed * dt;
      if (me.stepDist >= (speed > 6 ? 1.9 : 1.6)) { me.stepDist = 0; footstepSound(null); }
    }
    if (keys.Space && me.onGround) me.vy = JUMP;
    if (me.reloadSlot !== null && now >= me.reloadEnd) finishReload();
    if (me.wantFire) fire(now);
  }
  me.vy -= GRAV * dt;
  me.pos[1] += me.vy * dt;
  const g = groundAt(me.pos, activeBoxes);
  if (me.pos[1] <= g) { me.pos[1] = g; me.vy = 0; me.onGround = true; }
  else me.onGround = false;
}

function updateRemotes(dt) {
  const k = 1 - Math.exp(-dt * 12);
  for (const r of remotes.values()) {
    const p = r.group.position;
    p.x += (r.target[0] - p.x) * k;
    p.y += (r.target[1] - p.y) * k;
    p.z += (r.target[2] - p.z) * k;
    r.group.rotation.y = r.yaw;
    if (r.mixer) {
      const moving = r.last && Math.hypot(p.x - r.last.x, p.z - r.last.z) > dt * 0.8;
      playAnim(r, moving ? 'Run' : 'Idle');
      r.mixer.update(dt);
    }
    if (r.last) {
      const dist = Math.hypot(p.x - r.last.x, p.z - r.last.z);
      if (dist > dt * 0.8) {
        r.stepDist = (r.stepDist || 0) + dist;
        if (r.stepDist >= 1.6) { r.stepDist = 0; footstepSound([p.x, p.y + 0.1, p.z]); }
      }
    }
    r.last = { x: p.x, z: p.z };
  }
}

function updateView(dt) {
  camera.position.set(me.pos[0], me.pos[1] + EYE, me.pos[2]);
  camera.rotation.set(me.pitch, me.yaw, 0);
  listenerUpdate();
  gunKick = Math.max(0, gunKick - dt * 0.8);
  const t = performance.now() / 1000, bob = me.moving ? 1 : 0;
  gunRoot.position.set(gunX + Math.cos(t * 9) * 0.004 * bob, GUN_POS[1] - gunKick * 0.35 + Math.sin(t * 9) * 0.006 * bob, GUN_POS[2] + gunKick);
  drawT = Math.max(0, drawT - dt);
  const reloadTilt = me.reloadSlot !== null ? -0.35 : 0;
  gunRoot.rotation.z += (reloadTilt - gunRoot.rotation.z) * Math.min(1, dt * 8);
  gunRoot.position.y -= drawT * 0.6;
  gunRoot.rotation.x = -gunKick * 2.4;
  const flashing = performance.now() < muzzleUntil;
  muzzleLight.intensity = flashing ? 3.2 : 0;
  muzzle.material.opacity = flashing ? 0.95 : 0;
  muzzle.rotation.z = flashing ? Math.random() * 6.28 : 0;
  me.hurt = Math.max(0, me.hurt - dt * 1.5);
  $('hurt').style.opacity = me.hurt;
}

const fmt = (sec) => `${String(Math.floor(sec / 60))}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

function updateHud(now) {
  const left = roundEndsAt ? Math.max(0, (roundEndsAt - now) / 1000) : 0;
  $('timer').textContent = roundEndsAt ? fmt(left) : '';
  $('score').textContent = `Toi ${myKills} – ${oppKills} Adv.`;
  $('hp').style.width = `${Math.max(0, me.hp)}%`;
  const slot = me.slots[me.active];
  $('wname').textContent = slot ? (me.reloadSlot !== null ? `${WEAPONS[slot.weapon].name} · recharge` : WEAPONS[slot.weapon].name) : '';
  $('mag').textContent = slot ? (me.reloadSlot !== null ? '…' : slot.mag) : '';
  $('res').textContent = slot ? `/ ${slot.res}` : '';
  if ($('scoreboard').classList.contains('hidden') === false) renderScoreboard();
  const near = me.alive ? nearestSpot() : null;
  $('prompt').textContent = near ? `[E] Ramasser ${WEAPONS[near.weapon].name}` : '';
  const locked = document.pointerLockElement === canvas || touchMode;
  $('hint').classList.toggle('hidden', touchMode || (document.pointerLockElement === canvas) || chatOpen);
}

// ---------- Messages serveur ----------
function startRound(m) {
  if (m.round === 1) { myKills = 0; oppKills = 0; }
  if (builtMapIdx !== m.mapIdx) buildMap(m.mapIdx);
  available = new Map(Object.entries(m.weapons));
  refreshSpots();
  for (const [id, s] of Object.entries(m.spawns)) {
    if (id === myId) continue;
    const r = ensureRemote(id);
    r.group.position.set(s[0], s[1], s[2]);
    r.target = [...s];
    r.fresh = false;
  }
  setMode();
  spawnMe(m.spawns[myId]);
  phase = 'play';
  roundEndsAt = performance.now() + m.remainingMs;
  $('round').textContent = `Manche ${m.round}/${m.rounds} · ${MAPS[m.mapIdx].name}`;
  showOnly('hud');
  banner(`Manche ${m.round}/${m.rounds} — ${MAPS[m.mapIdx].name}`, 3500);
}

function onKill(m) {
  if (m.killer === myId) myKills++;
  else oppKills++;
  if (m.victim === myId) {
    me.alive = false;
    banner('Éliminé ! Réapparition dans quelques secondes…', 3000);
  }
  feed(`${esc(m.killerName)} ➜ ${esc(m.victimName)}`);
}

function onRespawn(m) {
  if (m.id === myId) {
    spawnMe(m.pos);
    me.alive = true;
    me.hp = 100;
    banner('Réapparu', 1500);
  } else {
    const r = ensureRemote(m.id);
    r.group.position.set(m.pos[0], m.pos[1], m.pos[2]);
    r.target = [...m.pos];
    r.fresh = false;
  }
}

function onRoundEnd(m) {
  phase = 'between';
  roundEndsAt = 0;
  me.wantFire = false;
  document.exitPointerLock();
  $('endTitle').textContent = `Manche ${m.round}/${m.rounds} terminée`;
  $('endBody').innerHTML = scoreTable(m.scores) + '<p class="hint">Prochaine manche dans quelques secondes…</p>';
  $('endBtn').classList.add('hidden');
  showOnly('endscreen');
}

function onMatchEnd(m) {
  phase = 'end';
  roundEndsAt = 0;
  me.wantFire = false;
  document.exitPointerLock();
  $('endTitle').textContent = m.winner ? `${m.winner} remporte la partie !` : 'Égalité !';
  $('endBody').innerHTML = scoreTable(m.scores);
  $('endBtn').textContent = 'Retour au salon';
  $('endBtn').classList.remove('hidden');
  showOnly('endscreen');
}

function handle(m) {
  switch (m.type) {
    case 'joined':
      myId = m.id;
      roomCode = m.room;
      myToken = m.token;
      retries = 0;
      saveSession();
      history.replaceState(null, '', `?room=${roomCode}`);
      phase = 'lobby';
      showOnly('lobby');
      break;
    case 'resume':
      if (builtMapIdx !== m.mapIdx) buildMap(m.mapIdx);
      available = new Map(Object.entries(m.weapons));
      refreshSpots();
      setMode();
      phase = 'play';
      roundEndsAt = performance.now() + m.remainingMs;
      myKills = m.kills; oppKills = m.oppKills;
      $('round').textContent = `Manche ${m.round}/${m.rounds} · ${MAPS[m.mapIdx].name}`;
      me.pos = [...m.pos];
      me.vy = 0;
      me.hp = m.hp;
      me.alive = m.alive;
      if (!me.slots[0]) { me.slots = [freshPistol(), null]; me.active = 0; }
      buildGun(me.slots[me.active].weapon);
      showOnly('hud');
      banner('Reconnecté !', 2000);
      break;
    case 'presence':
      banner(m.online ? `${nameOf(m.id)} est de retour` : `${nameOf(m.id)} a perdu la connexion… il peut revenir`, 4000);
      break;
    case 'error':
      if (m.expired) {
        clearSession();
        phase = 'menu';
        showOnly('menu');
        $('menuErr').textContent = m.msg;
        if (link) link.close();
        break;
      }
      if (phase === 'menu') $('menuErr').textContent = m.msg;
      else banner(m.msg, 3500);
      break;
    case 'lobby':
      lobbyPlayers = m.players;
      if (phase === 'play' || phase === 'between') leaveToLobby();
      else if (phase === 'lobby') renderLobby();
      break;
    case 'abandon':
      banner(`${m.name} a quitté la partie.`, 4000);
      leaveToLobby();
      break;
    case 'round': startRound(m); break;
    case 'shot': {
      const r = ensureRemote(m.from);
      const d = m.d, o = r.group.position;
      // Départ au canon de l'adversaire (épaule droite, légèrement devant)
      const start = [o.x + d[0] * 0.55 - d[2] * 0.22, o.y + 1.4 + d[1] * 0.55, o.z + d[2] * 0.55 + d[0] * 0.22];
      tracer(start, d, m.len, WEAPONS[m.weapon]?.color || 0xffe08a, 110);
      shotSound(m.weapon, start);
      break;
    }
    case 'reload': {
      const r = remotes.get(m.from);
      if (r) reloadSound([r.group.position.x, r.group.position.y + 1.2, r.group.position.z]);
      break;
    }
    case 'pos': {
      const r = ensureRemote(m.id);
      r.target = m.p;
      r.yaw = m.yaw;
      if (m.w && m.w !== r.weapon) setRemoteWeapon(r, m.w);
      if (r.fresh) { r.group.position.set(m.p[0], m.p[1], m.p[2]); r.fresh = false; }
      break;
    }
    case 'hp':
      if (m.id === myId) {
        if (m.hp < me.hp) me.hurt = 0.5;
        me.hp = m.hp;
        if (m.hp <= 0) me.alive = false;
      }
      break;
    case 'kill': onKill(m); break;
    case 'respawn': onRespawn(m); break;
    case 'pickupOk':
      me.slots[1] = { weapon: m.weapon, mag: WEAPONS[m.weapon].mag, res: WEAPONS[m.weapon].reserve };
      switchSlot(1);
      audioReady();
      banner(`Arme trouvée : ${WEAPONS[m.weapon].name}`, 2500);
      break;
    case 'weapon':
      available.set(m.id, m.available);
      refreshSpots();
      break;
    case 'roundEnd': onRoundEnd(m); break;
    case 'matchEnd': onMatchEnd(m); break;
    case 'chat': chatLine(m.name, m.text); break;
  }
}

// ---------- Réseau pair à pair (WebRTC via PeerJS, même principe que RaveDeWish) ----------
// L'hôte fait tourner la logique de partie (shared/game-core.js) dans son navigateur ; les invités s'y connectent directement.
// Aucun serveur à nous : le lien d'invitation suffit. L'hôte doit rester sur la page.
let reconnectTimer = null, retries = 0;
const SESSION_KEY = 'fpsopps-session';
const PEER_PREFIX = 'fpsopps-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
let myToken = null, isHost = false, link = null, hostPeer = null, hostCore = null, guestPeer = null, peerLib = null;
const saveSession = () => sessionStorage.setItem(SESSION_KEY, JSON.stringify({ room: roomCode, token: myToken, name: myName, host: isHost }));
const loadSession = () => { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; } };
const clearSession = () => sessionStorage.removeItem(SESSION_KEY);

function loadPeerLib() {
  if (window.Peer) return Promise.resolve();
  if (!peerLib) peerLib = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
    s.onload = resolve;
    s.onerror = () => { peerLib = null; reject(new Error('peerjs')); };
    document.head.appendChild(s);
  });
  return peerLib;
}
const randomCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

// Créer une partie : ce navigateur devient l'hôte
async function hostGame(name) {
  try { await loadPeerLib(); } catch { $('menuErr').textContent = 'Réseau indisponible. Vérifie ta connexion.'; return; }
  const code = randomCode();
  isHost = true;
  roomCode = code;
  hostCore = createGameCore();
  hostCore.hostRoom(code);
  // Le joueur hôte parle au cœur de jeu localement
  const local = { readyState: 1, send: (s) => handle(JSON.parse(s)) };
  link = { isOpen: () => true, send: (s) => hostCore.onMessage(local, s), close() {} };
  // Attendre que PeerJS ait réellement enregistré l'identifiant avant d'afficher le salon.
  // Sinon le lien peut être partagé trop tôt et l'invité reçoit "Salon introuvable".
  hostPeer = new Peer(PEER_PREFIX + code);
  hostPeer.on('connection', acceptGuest);
  let settled = false;
  const failHost = (message) => {
    if (settled) return;
    settled = true;
    $('menuErr').textContent = message;
    clearSession();
    try { hostPeer?.destroy(); } catch {}
    hostPeer = null;
  };
  const hostTimeout = setTimeout(() => {
    failHost('Le serveur de mise en relation ne répond pas. Réessaie dans quelques instants.');
  }, 15000);
  hostPeer.on('open', (id) => {
    if (settled) return;
    settled = true;
    clearTimeout(hostTimeout);
    // Le salon et son lien ne deviennent visibles qu'une fois l'ID joignable.
    sendMsg({ type: 'join', room: code, name });
  });
  hostPeer.on('error', (e) => {
    if (phase === 'menu' || phase === 'lobby') {
      failHost('Impossible d’ouvrir le salon (' + e.type + '). Réessaie.');
    } else {
      console.warn('PeerJS host error:', e);
    }
  });
}

// Un invité s'est connecté : on relaie ses messages au cœur de jeu
function acceptGuest(conn) {
  const w = { readyState: 1, send: (s) => { if (conn.open) conn.send(s); } };
  conn.on('data', (d) => hostCore.onMessage(w, typeof d === 'string' ? d : JSON.stringify(d)));
  conn.on('close', () => hostCore.onClose(w));
  conn.on('error', () => hostCore.onClose(w));
}

// Rejoindre (ou revenir dans) une partie : connexion directe à l'hôte
async function connectGuest(code, onReady) {
  try { await loadPeerLib(); } catch { $('menuErr').textContent = 'Réseau indisponible. Vérifie ta connexion.'; return; }
  if (guestPeer) guestPeer.destroy();
  guestPeer = new Peer();
  guestPeer.on('open', () => {
    const conn = guestPeer.connect(PEER_PREFIX + code, { reliable: true });
    link = { isOpen: () => conn.open, send: (s) => conn.send(s), close: () => conn.close() };
    conn.on('open', () => { retries = 0; onReady(); });
    conn.on('data', (d) => handle(typeof d === 'string' ? JSON.parse(d) : d));
    conn.on('close', onLinkLost);
    conn.on('error', onLinkLost);
  });
  guestPeer.on('error', (e) => {
    if (e.type === 'peer-unavailable' && phase === 'menu') { clearSession(); $('menuErr').textContent = 'Salon introuvable. Vérifie le code ou le lien.'; return; }
    onLinkLost();
  });
}

function joinGame(code, name) {
  isHost = false;
  roomCode = code;
  connectGuest(code, () => sendMsg({ type: 'join', room: code, name }));
}

// Coupure côté invité : on retente, la manche continue côté hôte
function onLinkLost() {
  if (isHost) return;
  if (!loadSession()) { if (phase !== 'menu') banner('Connexion perdue. Recharge la page.', 60000); return; }
  if (++retries > 40) { banner('Connexion impossible. Recharge la page.', 60000); return; }
  banner('Connexion perdue… reconnexion en cours', 2000);
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(rejoinNow, 1500);
}
function rejoinNow() {
  const s = loadSession();
  if (!s || s.host) return;
  isHost = false;
  connectGuest(s.room, () => sendMsg({ type: 'rejoin', room: s.room, token: s.token }));
}
// Revenir sur la page (onglet ré-affiché) : on se reconnecte tout de suite si besoin
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && loadSession() && !isHost && !(link && link.isOpen())) rejoinNow();
});

// ---------- Menu ----------
function readName() {
  const n = $('name').value.trim().slice(0, 16) || 'Joueur';
  localStorage.setItem('fpsName', n);
  return n;
}

$('name').value = localStorage.getItem('fpsName') || '';
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('roomInput').value = urlRoom.toUpperCase();

$('create').onclick = () => {
  audioReady();
  myName = readName();
  hostGame(myName);
};
$('join').onclick = () => {
  audioReady();
  const code = $('roomInput').value.trim().toUpperCase();
  if (!code) { $('menuErr').textContent = 'Entre le code du salon.'; return; }
  myName = readName();
  joinGame(code, myName);
};
$('copy').onclick = () => {
  navigator.clipboard?.writeText($('link').value);
  $('copy').textContent = 'Copié !';
  setTimeout(() => { $('copy').textContent = 'Copier'; }, 1500);
};
$('ready').onclick = () => sendMsg({ type: 'ready' });
$('endBtn').onclick = () => { if (phase === 'end') leaveToLobby(); };

// ---------- Clavier / souris ----------
function openChat() {
  if (phase !== 'play') return;
  chatOpen = true;
  for (const k in keys) delete keys[k];
  me.wantFire = false;
  document.exitPointerLock();
  $('chatInput').classList.remove('hidden');
  $('chatInput').focus();
}
function closeChat() {
  chatOpen = false;
  $('chatInput').classList.add('hidden');
  $('chatInput').blur();
}
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const t = e.target.value.trim();
    if (t) sendMsg({ type: 'chat', text: t });
    e.target.value = '';
    closeChat();
  } else if (e.key === 'Escape') {
    e.target.value = '';
    closeChat();
  }
});

window.addEventListener('keydown', (e) => {
  if (chatOpen) return;
  if (e.code === 'Tab') { e.preventDefault(); if (phase === 'play') { $('scoreboard').classList.remove('hidden'); renderScoreboard(); } return; }
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyR') startReload();
  else if (e.code === 'KeyE') tryPickup();
  else if (e.code === 'Digit1') switchSlot(0);
  else if (e.code === 'Digit2') switchSlot(1);
});
window.addEventListener('keyup', (e) => {
  delete keys[e.code];
  if (e.code === 'Tab') $('scoreboard').classList.add('hidden');
});

// Commandes tactiles : joystick gauche, glissement à droite pour regarder.
const touchUI = $('touchControls');
if (touchMode) touchUI.classList.add('active');
window.addEventListener('resize', () => {
  touchMode = matchMedia('(pointer:coarse)').matches || window.innerWidth < 800;
  touchUI.classList.toggle('active', touchMode);
});
const stickBase = $('stickBase'), stick = $('stick');
let stickPointer = null;
function resetStick() {
  touchMove.x = 0; touchMove.y = 0; stick.style.transform = 'translate(0,0)';
}
stickBase.addEventListener('pointerdown', (e) => {
  e.preventDefault(); stickPointer = e.pointerId; stickBase.setPointerCapture(e.pointerId);
});
stickBase.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickPointer) return;
  const r = stickBase.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const len = Math.max(1, Math.hypot(dx, dy)), scale = Math.min(1, 43 / len);
  const x = dx * scale, y = dy * scale;
  touchMove.x = x / 43; touchMove.y = y / 43;
  stick.style.transform = `translate(${x}px,${y}px)`;
});
stickBase.addEventListener('pointerup', (e) => { if (e.pointerId === stickPointer) { stickPointer = null; resetStick(); } });
stickBase.addEventListener('pointercancel', resetStick);
$('lookArea').addEventListener('pointerdown', (e) => {
  if (!touchMode || phase !== 'play') return;
  e.preventDefault(); lookPointer = e.pointerId; lastLookX = e.clientX; lastLookY = e.clientY;
  e.currentTarget.setPointerCapture(e.pointerId); audioReady();
});
$('lookArea').addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookPointer) return;
  const dx = e.clientX - lastLookX, dy = e.clientY - lastLookY;
  lastLookX = e.clientX; lastLookY = e.clientY;
  me.yaw -= dx * 0.004;
  me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - dy * 0.004));
});
$('lookArea').addEventListener('pointerup', () => { lookPointer = null; });
$('lookArea').addEventListener('pointercancel', () => { lookPointer = null; });
$('fireBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); me.wantFire = true; audioReady(); });
$('fireBtn').addEventListener('pointerup', () => { me.wantFire = false; });
$('fireBtn').addEventListener('pointercancel', () => { me.wantFire = false; });
$('jumpBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); if (me.onGround) me.vy = JUMP; });
$('reloadBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); startReload(); });
$('pickupBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); tryPickup(); });

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  audioReady();
  if (document.pointerLockElement !== canvas) {
    if (phase === 'play' && !chatOpen) canvas.requestPointerLock();
    return;
  }
  me.wantFire = true;
});
window.addEventListener('mouseup', () => { me.wantFire = false; });
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  me.yaw -= e.movementX * 0.0022;
  me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - e.movementY * 0.0022));
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas) me.wantFire = false;
});

// Reprise automatique si on revient sur la page avec une session en cours
const savedSession = loadSession();
if (savedSession) {
  roomCode = savedSession.room;
  myName = savedSession.name;
  $('name').value = savedSession.name;
  if (savedSession.host) {
    // La page de l'hôte a été rechargée : le salon n'existe plus
    clearSession();
    $('menuErr').textContent = 'Ta partie hébergée a été fermée (la page a été rechargée).';
  } else {
    $('menuErr').textContent = 'Reconnexion à ta partie…';
    rejoinNow();
  }
}

// ---------- Boucle ----------
let last = performance.now();
let lastSend = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (phase === 'play') {
    updateLocal(dt, now);
    updateRemotes(dt);
    if (now - lastSend > SEND_EVERY) {
      lastSend = now;
      sendMsg({ type: 'move', p: me.pos.map((v) => +v.toFixed(2)), yaw: me.yaw, pitch: me.pitch, w: me.slots[me.active]?.weapon });
    }
    updateHud(now);
  }
  updateView(dt);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
