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

// Map "Maison" : rez-de-chaussée de la maison de Celulle9, reproduit à partir de world.js
// (mêmes murs, ouvertures, pièces et meubles). Sans le fantôme ni les marques de sang.
// Les murs sont des boîtes qui collisionnent ; le décor (tapis, carrelage, cadres) ne collisionne pas.
function wallSeg(x1, z1, x2, z2, c, h = 3, t = 0.2) {
  return { p: [(x1 + x2) / 2, h / 2, (z1 + z2) / 2], s: [Math.abs(x2 - x1) || t, h, Math.abs(z2 - z1) || t], c };
}
// Mur habillé : papier peint en haut, lambris en bas (textures procédurales côté navigateur)
function wall(x1, z1, x2, z2) {
  const b = wallSeg(x1, z1, x2, z2, 0xffffff);
  return [
    { ...b, p: [b.p[0], 2, b.p[2]], s: [b.s[0], 2, b.s[2]], tex: 'wallpaper' },
    { ...b, p: [b.p[0], 0.5, b.p[2]], s: [b.s[0], 1, b.s[2]], c: 0xffffff, tex: 'wainscot' },
  ];
}
// Meuble posé au sol : (x, z) = centre, y0 = pied, sx/sy/sz = dimensions
function fx(x, y0, z, sx, sy, sz, c) {
  return { p: [x, y0 + sy / 2, z], s: [sx, sy, sz], c };
}
function deco(x, y, z, sx, sy, sz, c, tex) {
  return { p: [x, y, z], s: [sx, sy, sz], c, tex };
}
function makeHouseMap() {
  const EXT = 0x47443b, HALL = 0x59513f, SALON = 0x5a3633, KITCHEN = 0x59604f, STUDY = 0x33473f, BED = 0x4a5060;
  const WOOD = 0x5b3a27, DARK = 0x1b120d, CAB = 0x3b2a20, STONE = 0x6b655c, GREEN = 0x2d4034;
  const WHITE = 0xb9b4a4, SHEET = 0x8d897c, BLUE = 0x25364e, CLOTH = 0x54262a, BRASS = 0x9b7a45;
  const boxes = [
    // Enveloppe (l'entrée sud est ouverte, la porte de la cave au nord reste fermée)
    ...wall(-8, 0, -8, 8), ...wall(-8, -8, -8, 0),
    ...wall(8, 0, 8, 8), ...wall(8, -8, 8, 0),
    ...wall(-8, 8, -1.7, 8), ...wall(-1.7, 8, -0.7, 8),
    ...wall(0.7, 8, 1.7, 8), ...wall(1.7, 8, 8, 8),
    ...wall(-8, -8, 8, -8),
    // Cloisons est-ouest : entre cuisine/salon et chambre/bureau
    ...wall(-8, 0, -1.7, 0), ...wall(1.7, 0, 8, 0),
    // Cloisons nord-sud du couloir, avec les ouvertures des portes (salon/bureau à z=4, cuisine/chambre à z=-4)
    ...wall(-1.7, 0, -1.7, 3.35), ...wall(-1.7, 4.65, -1.7, 8),
    ...wall(-1.7, -8, -1.7, -4.65), ...wall(-1.7, -3.35, -1.7, 0),
    ...wall(1.7, 0, 1.7, 3.35), ...wall(1.7, 4.65, 1.7, 8),
    ...wall(1.7, -8, 1.7, -4.65), ...wall(1.7, -3.35, 1.7, 0),
    // Linteaux au-dessus des portes
    deco(-1.7, 2.7, 4, 0.2, 0.6, 1.3, HALL), deco(-1.7, 2.7, -4, 0.2, 0.6, 1.3, HALL),
    deco(1.7, 2.7, 4, 0.2, 0.6, 1.3, HALL), deco(1.7, 2.7, -4, 0.2, 0.6, 1.3, HALL),
    // Salon : cheminée (manteau en décor), canapé, table basse, grande horloge, piano et son tabouret, étagère
    fx(-7.7, 0, 1.9, 0.5, 1.4, 1.8, STONE),
    fx(-4.6, 0, 5.9, 2.2, 0.5, 0.9, CLOTH), fx(-4.6, 0.5, 6.28, 2.2, 0.7, 0.24, CLOTH),
    fx(-5.75, 0, 5.9, 0.2, 0.5, 0.9, CLOTH), fx(-3.45, 0, 5.9, 0.2, 0.5, 0.9, CLOTH),
    fx(-4.6, 0, 4.5, 1.1, 0.4, 0.6, DARK),
    fx(-5.6, 0, 0.42, 0.8, 2.6, 0.5, WOOD),
    fx(-3.4, 0, 0.5, 1.65, 1.3, 0.8, 0x141414), fx(-3.4, 0, 1.35, 0.46, 0.85, 0.46, WOOD),
    fx(-7.72, 0, 6.6, 0.4, 2.3, 1.7, CAB),
    // Cuisine : plan de travail, placards hauts, frigo, table et chaises
    fx(-4.6, 0, -7.6, 4.2, 0.9, 0.65, GREEN), fx(-4.6, 0.9, -7.6, 4.3, 0.06, 0.72, STONE),
    fx(-5.3, 1.55, -7.75, 2.4, 0.7, 0.4, GREEN),
    fx(-7.4, 0, -7.3, 0.9, 2, 0.9, WHITE),
    fx(-4.7, 0, -3.6, 1.9, 0.8, 1.2, WOOD),
    fx(-5.3, 0, -4.5, 0.46, 0.85, 0.46, WOOD), fx(-4.1, 0, -4.5, 0.46, 0.85, 0.46, WOOD), fx(-4.7, 0, -2.7, 0.46, 0.85, 0.46, WOOD),
    // Entrée : console, tapis du couloir (décor)
    fx(1.25, 0, 6.4, 0.5, 0.8, 0.9, WOOD),
    // Bureau : bureau, fauteuil, bibliothèques
    fx(5.4, 0, 5.6, 2, 0.8, 1, DARK), fx(5.4, 0, 6.5, 0.46, 0.85, 0.46, WOOD),
    fx(3.6, 0, 7.8, 1.6, 2.3, 0.4, CAB), fx(5.5, 0, 7.8, 1.6, 2.3, 0.4, CAB),
    fx(7.7, 0, 1.6, 0.4, 2.3, 1.6, CAB), fx(5.2, 0, 0.3, 1.6, 2.3, 0.4, CAB),
    // Chambre d'enfant : lit, tête de lit, armoire, coffre à jouets
    fx(6.6, 0, -6.6, 1.5, 0.6, 2.2, WOOD), fx(6.6, 0.6, -6.55, 1.4, 0.2, 2.05, SHEET),
    fx(6.6, 0.4, -7.75, 1.55, 1, 0.1, WOOD),
    fx(2.3, 0, -7.55, 1, 1.8, 0.7, WOOD),
    fx(2.6, 0, -1, 0.9, 0.45, 0.6, GREEN),
  ];
  const decor = [
    // Carrelage de la cuisine, tapis du salon et du couloir
    deco(-4.85, 0.005, -4, 6.3, 0.01, 8, 0xffffff, 'tiles'),
    deco(0, 0.012, 0, 1.5, 0.012, 14, CLOTH),
    deco(-4.6, 0.01, 4.6, 3, 0.012, 3, GREEN),
    // Cadres du couloir, cadre du miroir, plafonnier de la chambre
    deco(-1.6, 1.75, 1.5, 0.05, 0.9, 0.72, BRASS), deco(1.6, 1.75, -1.3, 0.05, 0.9, 0.72, BRASS),
    deco(-1.6, 1.75, -6.3, 0.05, 0.9, 0.72, BRASS), deco(1.6, 1.75, 1.6, 0.05, 0.9, 0.72, BRASS),
    deco(4.5, 1.55, -7.9, 1.15, 1.85, 0.08, BRASS),
    // Mantel de la cheminée et calendrier de la cuisine
    deco(-7.62, 1.45, 1.9, 0.68, 0.1, 2.1, DARK), deco(-2.95, 1.7, -0.2, 0.02, 0.75, 0.6, 0xd6cdb2),
  ];
  return {
    id: 'maison',
    name: 'Maison (Celulle9)',
    bg: 0x0d0505,
    floor: 0x4c3424,
    floorTex: 'planks',
    ceilingTex: 'plaster',
    size: 16,
    fog: [25, 90],
    // Lumière d'ambiance rouge, sombre et chaude (comme les couloirs de Celulle9)
    hemi: { color: 0xb89a8a, ground: 0x4a3a33, intensity: 1.15 },
    sun: 0,
    lampColor: 0xffc090,
    lampIntensity: 34,
    // Taches de sang sur les murs (plans transparents, à hauteur des yeux)
    decals: [
      { x: -7.87, y: 1.4, z: 2.8, ry: Math.PI / 2, w: 0.9, h: 1.2, seed: 2 },
      { x: 7.87, y: 1.45, z: 5.1, ry: -Math.PI / 2, w: 0.95, h: 1.3, seed: 6 },
      { x: -0.9, y: 1.35, z: -7.87, ry: 0, w: 0.9, h: 1.1, seed: 10 },
      { x: 5.8, y: 1.45, z: 7.87, ry: Math.PI, w: 0.9, h: 1.15, seed: 16 },
    ],
    // Plafonniers chauds, placés par pièce, plus une lampe sur la console de l'entrée
    lamps: [[-4.8, 2.7, 0.5], [4.8, 2.7, -1], [0, 2.7, 4.5], [0, 2.7, -4]],
    ceiling: 3.1,
    boxes,
    decor,
    spawns: [[-6.5, 0, -3.5], [6.3, 0, 2.5], [-6.5, 0, 6.5], [4.2, 0, -3.5]],
    weapons: [
      { id: 'maison-1', pos: [-6.6, 0, -1.2], weapon: 'smg' },
      { id: 'maison-2', pos: [6.6, 0, -1.2], weapon: 'sniper' },
      { id: 'maison-3', pos: [0, 0, 6.5], weapon: 'shotgun' },
      { id: 'maison-4', pos: [-2.8, 0, -5.8], weapon: 'pistol' },
      { id: 'maison-5', pos: [3.2, 0, 5.2], weapon: 'smg' },
    ],
  };
}

const ALL_MAPS = [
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

// Maps jouables : seule la maison de Celulle9 est active pour l'instant (les autres restent dans ALL_MAPS)
export const MAPS = [makeHouseMap()];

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
