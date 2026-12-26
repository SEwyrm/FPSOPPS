// Données partagées entre le serveur et le navigateur.
// Une "boîte" = { p: [x, y, z] (centre), s: [largeur, hauteur, profondeur], c: couleur }
// Le sol est à y = 0.

export const WEAPONS = {
  pistol:  { name: 'Pistolet',      dmg: 22, rate: 0.28,  mag: 12, reserve: 48,  reload: 1.1, spread: 0.008, auto: false, range: 250, pellets: 1, color: 0x9aa4ad },
  smg:     { name: 'SMG',           dmg: 11, rate: 0.075, mag: 30, reserve: 120, reload: 1.6, spread: 0.035, auto: true,  range: 120, pellets: 1, color: 0xe0b040 },
  shotgun: { name: 'Fusil à pompe', dmg: 14, rate: 0.9,   mag: 6,  reserve: 24,  reload: 2.2, spread: 0.10,  auto: false, range: 45,  pellets: 8, color: 0xb0432f },
  sniper:  { name: 'Sniper',        dmg: 95, rate: 1.3,   mag: 4,  reserve: 12,  reload: 2.5, spread: 0.002, auto: false, range: 600, pellets: 1, color: 0x3fb98c },
};

// Murs d'enceinte autour de (cx, cz) : carré de demi-côté "half"
export function border(half, cx = 0, cz = 0, h = 5, t = 1, c = 0x4b5058) {
  return [
    { p: [cx, h / 2, cz - half - t / 2], s: [half * 2 + 2 * t, h, t], c },
    { p: [cx, h / 2, cz + half + t / 2], s: [half * 2 + 2 * t, h, t], c },
    { p: [cx - half - t / 2, h / 2, cz], s: [t, h, half * 2], c },
    { p: [cx + half + t / 2, h / 2, cz], s: [t, h, half * 2], c },
  ];
}

// Map "Maison" : grande maison sombre, pièces et couloirs générés de façon déterministe
// (le serveur et le navigateur calculent exactement le même plan).
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function makeHouseMap() {
  const N = 8, C = 10, H = (N * C) / 2;      // 80 m x 80 m : grille de 8 x 8 pièces de 10 m
  const WALL_H = 3.2, WALL_T = 0.4, DOOR = 1.6;
  const rand = rng(20261226);
  const wallC = 0x2b2622, furnC = 0x3a2e24;
  const boxes = border(H, 0, 0, WALL_H, 1, wallC);
  const spawnCells = [[0, 0], [N - 1, N - 1], [0, N - 1], [N - 1, 0]];
  const isSpawn = (i, j) => spawnCells.some(([a, b]) => a === i && b === j);

  // Cloison : along "x" (mur horizontal) ou along "z" (mur vertical), avec parfois une porte
  function partition(cx, cz, alongX) {
    if (rand() < 0.4) return;                      // ouverture libre
    const full = rand() < 0.5;
    if (full) {
      boxes.push({ p: [cx, WALL_H / 2, cz], s: alongX ? [C, WALL_H, WALL_T] : [WALL_T, WALL_H, C], c: wallC });
    } else {
      const half = (C - DOOR) / 2, off = (C + DOOR) / 4;
      for (const sgn of [-1, 1]) {
        boxes.push({
          p: alongX ? [cx + sgn * off, WALL_H / 2, cz] : [cx, WALL_H / 2, cz + sgn * off],
          s: alongX ? [half, WALL_H, WALL_T] : [WALL_T, WALL_H, half],
          c: wallC,
        });
      }
    }
  }
  // Murs intérieurs : lignes verticales (x) et horizontales (z), sauf le contour déjà posé
  for (let i = 1; i < N; i++) for (let j = 0; j < N; j++) partition(-H + i * C, -H + j * C + C / 2, false);
  for (let i = 1; i < N; i++) for (let j = 0; j < N; j++) partition(-H + j * C + C / 2, -H + i * C, true);

  // Meubles dans les pièces (jamais dans les pièces de départ)
  const cellCenter = (i, j) => [-H + i * C + C / 2, -H + j * C + C / 2];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (isSpawn(i, j) || rand() < 0.4) continue;
    const w = 1 + rand() * 2, d = 1 + rand() * 1.5, h = 0.7 + rand() * 1.2;
    const [cx, cz] = cellCenter(i, j);
    const reach = (C - Math.max(w, d) - 1.6) / 2;
    const x = cx + (rand() * 2 - 1) * reach, z = cz + (rand() * 2 - 1) * reach;
    boxes.push({ p: [x, h / 2, z], s: [w, h, d], c: furnC });
  }

  // Points de départ : coins de la maison
  const spawns = spawnCells.map(([i, j]) => { const [x, z] = cellCenter(i, j); return [x, 0, z]; });

  // Armes cachées : coins de pièces libres
  const inside = (x, z) => boxes.some((b) => Math.abs(x - b.p[0]) < b.s[0] / 2 + 0.5
    && Math.abs(z - b.p[2]) < b.s[2] / 2 + 0.5);
  const kinds = ['smg', 'shotgun', 'sniper', 'smg', 'shotgun'];
  const weapons = [];
  let guard = 0;
  while (weapons.length < kinds.length && guard++ < 500) {
    const i = Math.floor(rand() * N), j = Math.floor(rand() * N);
    if (isSpawn(i, j)) continue;
    const x = -H + i * C + 1.2 + rand() * 1.5, z = -H + j * C + 1.2 + rand() * 1.5;
    if (inside(x, z)) continue;
    weapons.push({ id: `maison-${weapons.length + 1}`, pos: [x, 0, z], weapon: kinds[weapons.length] });
  }

  // Quelques lampes éparses : seules sources de lumière, la maison reste sombre
  const lamps = [];
  for (let i = 0; i < N; i += 3) for (let j = 0; j < N; j += 3) {
    const [x, z] = cellCenter(i + 1 < N ? i + 1 : i, j + 1 < N ? j + 1 : j);
    lamps.push([x, WALL_H - 0.4, z]);
  }

  return {
    id: 'maison',
    name: 'Maison (sombre)',
    bg: 0x050607,
    floor: 0x1f1812,
    size: H * 2,
    fog: [14, 48],
    ambient: 0.5,
    sun: 0.25,
    lamps,
    ceiling: WALL_H,
    boxes,
    spawns,
    weapons,
  };
}

export const MAPS = [
  {
    id: 'usine',
    name: 'Usine abandonnée',
    bg: 0x14181d,
    floor: 0x3a3f45,
    boxes: [
      ...border(30),
      { p: [-10, 0.5, -10], s: [2, 1, 2], c: 0x8a6a3c },
      { p: [-10, 1.5, -10], s: [2, 1, 2], c: 0x8a6a3c },
      { p: [10, 1, -5], s: [6, 2, 1], c: 0x59636d },
      { p: [0, 2, 10], s: [1, 4, 12], c: 0x59636d },
      { p: [-18, 1, 12], s: [10, 2, 2], c: 0x59636d },
      { p: [18, 0.75, 18], s: [4, 1.5, 4], c: 0x8a6a3c },
      { p: [-5, 0.5, -25], s: [10, 1, 1], c: 0x59636d },
      { p: [24, 2.5, -8], s: [3, 5, 3], c: 0x6b7480 },
    ],
    spawns: [[-25, 0, -25], [25, 0, 25], [-25, 0, 25], [25, 0, -25]],
    weapons: [
      { id: 'usine-1', pos: [-12.5, 0, -12.5], weapon: 'smg' },
      { id: 'usine-2', pos: [26, 0, -26], weapon: 'sniper' },
      { id: 'usine-3', pos: [-26, 0, 22], weapon: 'shotgun' },
      { id: 'usine-4', pos: [4, 0, 20], weapon: 'smg' },
    ],
  },
  {
    id: 'village',
    name: 'Village enneigé',
    bg: 0xbfd3e6,
    floor: 0xe8eef2,
    boxes: [
      ...border(30, 0, 0, 4, 1, 0x7a6a5a),
      { p: [-12, 2, -12], s: [7, 4, 7], c: 0x8c5a3c },
      { p: [12, 2, 12], s: [7, 4, 7], c: 0x8c5a3c },
      { p: [-14, 1.5, 12], s: [6, 3, 5], c: 0x6e4a32 },
      { p: [14, 1.5, -14], s: [6, 3, 5], c: 0x6e4a32 },
      { p: [0, 1.5, 0], s: [3, 3, 3], c: 0x9b7b5b },
      { p: [-22, 0.5, -6], s: [0.4, 1, 10], c: 0x5a4030 },
      { p: [22, 0.5, 6], s: [0.4, 1, 10], c: 0x5a4030 },
      { p: [-4, 0.5, 6], s: [2, 1, 2], c: 0x7f8a94 },
      { p: [6, 0.4, -8], s: [1.5, 0.8, 1.5], c: 0x7f8a94 },
    ],
    spawns: [[-26, 0, 0], [26, 0, 0], [0, 0, -26], [0, 0, 26]],
    weapons: [
      { id: 'village-1', pos: [-20, 0, -20], weapon: 'shotgun' },
      { id: 'village-2', pos: [20, 0, 6], weapon: 'smg' },
      { id: 'village-3', pos: [0, 0, -16], weapon: 'sniper' },
      { id: 'village-4', pos: [-26, 0, 20], weapon: 'smg' },
    ],
  },
  {
    id: 'bunker',
    name: 'Bunker',
    bg: 0x0c0f0c,
    floor: 0x2a2f2a,
    boxes: [
      ...border(30, 0, 0, 4, 1, 0x3a403a),
      { p: [-15, 2, -10], s: [30, 4, 1], c: 0x4a524a },
      { p: [15, 2, 8], s: [30, 4, 1], c: 0x4a524a },
      { p: [-8, 2, 14], s: [1, 4, 20], c: 0x4a524a },
      { p: [8, 2, -18], s: [1, 4, 14], c: 0x4a524a },
      { p: [0, 0.5, 0], s: [3, 1, 3], c: 0x5b4f3f },
      { p: [-20, 1, 0], s: [4, 2, 4], c: 0x5b4f3f },
      { p: [20, 1, -2], s: [4, 2, 4], c: 0x5b4f3f },
    ],
    spawns: [[-26, 0, -26], [26, 0, 26], [-26, 0, 26], [26, 0, -26]],
    weapons: [
      { id: 'bunker-1', pos: [-20, 0, -4], weapon: 'sniper' },
      { id: 'bunker-2', pos: [20, 0, -20], weapon: 'smg' },
      { id: 'bunker-3', pos: [0, 0, 20], weapon: 'shotgun' },
      { id: 'bunker-4', pos: [-26, 0, 6], weapon: 'shotgun' },
    ],
  },
  {
    id: 'cellule9a',
    name: 'Complexe CELLULE9A',
    bg: 0x7d8580,
    floor: 0x777d78,
    boxes: [
      ...border(30, 0, 0, 4.5, 1, 0x59615d),
      // Cloisons et couloirs principaux
      { p: [-12, 1.8, -15], s: [1, 3.6, 28], c: 0xb5b9ae },
      { p: [12, 1.8, -15], s: [1, 3.6, 28], c: 0xb5b9ae },
      { p: [-12, 1.8, 15], s: [1, 3.6, 28], c: 0xb5b9ae },
      { p: [12, 1.8, 15], s: [1, 3.6, 28], c: 0xb5b9ae },
      { p: [0, 1.8, -1], s: [24, 3.6, 1], c: 0xb5b9ae },
      { p: [0, 1.8, 13], s: [24, 3.6, 1], c: 0xb5b9ae },
      { p: [-21, 1.8, 0], s: [1, 3.6, 22], c: 0xb5b9ae },
      { p: [21, 1.8, 0], s: [1, 3.6, 22], c: 0xb5b9ae },
      { p: [-21, 1.8, -12], s: [18, 3.6, 1], c: 0xb5b9ae },
      { p: [21, 1.8, -12], s: [18, 3.6, 1], c: 0xb5b9ae },
      // Cloisons basses pour créer des lignes de tir
      { p: [-6, 0.65, -20], s: [7, 1.3, 0.35], c: 0x9ca49d },
      { p: [6, 0.65, -20], s: [7, 1.3, 0.35], c: 0x9ca49d },
      { p: [-6, 0.65, 20], s: [7, 1.3, 0.35], c: 0x9ca49d },
      { p: [6, 0.65, 20], s: [7, 1.3, 0.35], c: 0x9ca49d },
      // Bureaux, comptoirs et armoires (collisions)
      { p: [-20, 0.65, -5], s: [5, 1.3, 2], c: 0x655f55 },
      { p: [20, 0.65, 5], s: [5, 1.3, 2], c: 0x655f55 },
      { p: [-5, 0.65, 7], s: [4, 1.3, 2], c: 0x655f55 },
      { p: [5, 0.65, -7], s: [4, 1.3, 2], c: 0x655f55 },
      { p: [-25, 1.2, 8], s: [2, 2.4, 3], c: 0x626b68 },
      { p: [25, 1.2, -8], s: [2, 2.4, 3], c: 0x626b68 }
    ],
    spawns: [[-26, 0, -25], [26, 0, 25], [-26, 0, 25], [26, 0, -25]],
    weapons: [
      { id: 'cellule-1', pos: [-18, 0, -21], weapon: 'smg' },
      { id: 'cellule-2', pos: [18, 0, 21], weapon: 'shotgun' },
      { id: 'cellule-3', pos: [0, 0, 8], weapon: 'sniper' },
      { id: 'cellule-4', pos: [0, 0, -8], weapon: 'smg' }
    ]
  }
];

MAPS.push(makeHouseMap());

// Goulag : petite arène 1 contre 1, loin des cartes (coordonnées absolues)
export const GULAG = {
  center: [500, 0, 500],
  bg: 0x0b0b0f,
  spawns: [[492, 0, 500], [508, 0, 500]],
  boxes: [
    ...border(10, 500, 500, 4, 1, 0x3a3d44),
    { p: [496, 0.5, 496], s: [2, 1, 2], c: 0x6b5a4a },
    { p: [504, 0.5, 504], s: [2, 1, 2], c: 0x6b5a4a },
    { p: [500, 0.6, 500], s: [1.5, 1.2, 1.5], c: 0x6b5a4a },
  ],
};
