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
  ,{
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
