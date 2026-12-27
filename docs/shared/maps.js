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

// Map "Maison" : grande maison de 40 m x 40 m, pièces séparées par de vrais murs et des portes.
// Plan : salon, cuisine, couloir d'entrée, bureau, chambre parents, salle de bain, chambre enfant.
// Sans monstre ni marques d'horreur. Serveur et navigateur utilisent les mêmes données.
const HS = 20;        // demi-côté de la maison
const WT = 0.25;      // épaisseur des murs
const WH = 3;         // hauteur des murs
const DOOR_W = 1.3;   // largeur des ouvertures de porte
const XK = 1.3;       // élargissement de la maison sur l'axe X (plus large que profonde)

// Mur (boîtes) : partie basse en lambris, partie haute en tex. Une seule boîte par morceau.
function wallPiece(p, s, tex) {
  return [
    { wall: true, p: [p[0], 0.5, p[2]], s: [s[0], 1, s[2]], c: 0xffffff, tex: 'wainscot' },
    { wall: true, p: [p[0], 2, p[2]], s: [s[0], 2, s[2]], c: 0xffffff, tex },
  ];
}
// Ligne de mur : axe 'x' (mur à x = fixed, de z=a à z=b) ou 'z' (mur à z = fixed, de x=a à x=b).
// Les portes (centres sur l'axe) coupent le mur en morceaux.
function wallLine(axis, fixed, a, b, doors = [], tex = 'plaster') {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const out = [];
  const piece = (s, e) => {
    if (e - s < 0.05) return;
    const mid = (s + e) / 2, len = e - s;
    if (axis === 'x') out.push(...wallPiece([fixed, 0, mid], [WT, 0, len], tex));
    else out.push(...wallPiece([mid, 0, fixed], [len, 0, WT], tex));
  };
  let start = lo;
  for (const d of [...doors].sort((p, q) => p - q)) {
    piece(start, d - DOOR_W / 2);
    start = d + DOOR_W / 2;
  }
  piece(start, hi);
  return out;
}
// Meuble posé au sol : (x, z) = centre, y0 = pied, sx/sy/sz = dimensions
function fx(x, y0, z, sx, sy, sz, c, tex) {
  return { p: [x, y0 + sy / 2, z], s: [sx, sy, sz], c, ...(tex ? { tex } : {}) };
}
function deco(x, y, z, sx, sy, sz, c, tex) {
  return { p: [x, y, z], s: [sx, sy, sz], c, ...(tex ? { tex } : {}) };
}
function makeHouseMap() {
  const WOOD = 0x6b4530, DARK = 0x2a1d15, CAB = 0x4a3324, STONE = 0x6b655c, GREEN = 0x2f4234;
  const WHITE = 0xcfcabb, SHEET = 0x9b968a, BLUE = 0x2b3d58, CLOTH = 0x5a2a2c, BRASS = 0xa0804e, BLACK = 0x141414;
  const rawBoxes = [
    // Enveloppe : entrée au sud (ouverture centrale)
    ...wallLine('x', -HS, -HS, HS, [], 'plaster'),
    ...wallLine('x', HS, -HS, HS, [], 'plaster'),
    ...wallLine('z', -HS, -HS, HS, [], 'plaster'),
    ...wallLine('z', HS, -HS, HS, [0], 'plaster'),
    // Salon | couloir | bureau, et cuisine | couloir | chambre parents
    ...wallLine('x', -4.25, 0, HS, [10], 'plaster'),
    ...wallLine('x', -4.25, -HS, 0, [-10], 'plaster'),
    ...wallLine('x', 4.25, 0, HS, [10], 'plaster'),
    ...wallLine('x', 4.25, -HS, 0, [-10], 'wallpaper'),
    // Cuisine | salon, parents | bureau, bureau | chambre enfant
    ...wallLine('z', 0, -HS, -4.25, [-12], 'plaster'),
    ...wallLine('z', 0, 4.25, 12, [8], 'wallpaper'),
    ...wallLine('z', 0, 12, HS, [16], 'plaster'),
    // Salle de bain | chambre parents, chambre enfant | chambre parents, salle de bain | chambre enfant
    ...wallLine('x', 12, -HS, -12, [-16], 'tiles'),
    ...wallLine('x', 12, -12, 0, [-6], 'wallpaper'),
    ...wallLine('z', -12, 12, HS, [16], 'tiles'),
    // Salon : cheminée, canapé, table basse, meuble TV, piano
    fx(-19.5, 0, 5, 0.9, 1.2, 2.4, 0x6a3d2c, 'brick'),
    fx(-15.6, 0, 6.5, 1.0, 0.45, 2.2, CLOTH),
    fx(-16.0, 0.45, 6.5, 0.35, 0.55, 2.2, CLOTH),
    fx(-14, 0, 6.5, 1.2, 0.45, 0.7, DARK),
    fx(-12.2, 0, 2.6, 0.9, 0.9, 0.9, CLOTH),
    fx(-19.6, 0, 14, 0.5, 0.6, 2.5, WOOD),
    fx(-8, 0, 17, 1.5, 1.2, 0.7, BLACK),
    fx(-8, 0, 15.6, 0.45, 0.5, 0.45, WOOD),
    fx(-19.7, 0, 18.4, 0.5, 2.2, 1.6, CAB),
    // Cuisine : plan de travail, frigo, table et chaises
    fx(-14, 0, -19.4, 8, 0.9, 0.7, GREEN),
    fx(-14, 0.9, -19.4, 8.1, 0.06, 0.75, STONE, 'plaster'),
    fx(-19.4, 0, -13, 0.7, 0.9, 6, GREEN),
    fx(-19.4, 0.9, -13, 0.75, 0.06, 6.1, STONE, 'plaster'),
    fx(-19.4, 0, -4.5, 0.9, 2.0, 0.9, WHITE),
    fx(-14, 1.6, -19.7, 8, 0.7, 0.4, GREEN),
    fx(-11, 0, -10, 2.4, 0.8, 1.4, WOOD),
    fx(-12.3, 0, -10, 0.5, 0.9, 0.5, 0x3a2619),
    fx(-9.7, 0, -10, 0.5, 0.9, 0.5, 0x3a2619),
    fx(-11, 0, -8.6, 0.5, 0.9, 0.5, 0x3a2619),
    fx(-11, 0, -11.4, 0.5, 0.9, 0.5, 0x3a2619),
    // Couloir d'entrée : console, portemanteau, plante
    fx(2.5, 0, 18.5, 1.2, 0.8, 0.5, WOOD),
    fx(-3.5, 0, 17.5, 0.5, 1.8, 0.5, WOOD),
    fx(3.6, 0, -15, 0.6, 1.2, 0.6, GREEN),
    // Bureau : bureau, fauteuil, bibliothèques, classeur
    fx(15, 0, 16, 2.6, 0.8, 1.2, DARK),
    fx(15, 0, 17.6, 0.5, 0.9, 0.5, WOOD),
    fx(19.6, 0, 5, 0.4, 2.4, 4, CAB),
    fx(19.6, 0, 11, 0.4, 2.4, 3, CAB),
    fx(5.9, 0, 0.4, 2.6, 2.3, 0.4, CAB),
    fx(5.2, 0, 17, 0.6, 1.3, 0.6, CAB),
    // Chambre parents : lit, tables de nuit, armoire, commode
    fx(8, 0, -16, 2.0, 0.6, 2.6, WOOD),
    fx(8, 0.6, -16, 1.9, 0.2, 2.5, SHEET),
    fx(8, 0.4, -19.5, 2.2, 1.0, 0.15, WOOD),
    fx(5.6, 0, -18.8, 0.6, 0.5, 0.6, WOOD),
    fx(10.4, 0, -18.8, 0.6, 0.5, 0.6, WOOD),
    fx(4.7, 0, -6, 0.6, 2.2, 2.2, CAB),
    fx(11.5, 0, -2.5, 0.6, 1.0, 1.6, WOOD),
    // Salle de bain : baignoire, WC, lavabo
    fx(16.5, 0, -19.1, 1.7, 0.6, 0.8, WHITE),
    fx(19.2, 0, -14.5, 0.5, 0.45, 0.7, WHITE),
    fx(13.2, 0, -14, 0.5, 0.9, 0.6, WHITE),
    // Chambre enfant : lit, bureau, coffre à jouets, armoire
    fx(18, 0, -9, 1.2, 0.5, 2.0, BLUE),
    fx(18, 0.5, -9.9, 1.2, 0.5, 0.12, BLUE),
    fx(14, 0, -2, 1.4, 0.8, 0.7, WHITE),
    fx(18.5, 0, -1.5, 0.9, 0.5, 0.6, GREEN),
    fx(19.4, 0, -6, 0.6, 2.2, 2.5, CAB),
  ];
  const rawDecor = [
    // Sols : parquet partout, carrelage en cuisine et salle de bain, tapis
    deco(-12.125, 0.005, -10, 15.75, 0.01, 19.5, 0xffffff, 'tiles'),
    deco(16, 0.005, -16, 7.5, 0.01, 7.5, 0xffffff, 'tiles'),
    deco(-14, 0.01, 6.5, 4, 0.012, 3, GREEN),
    deco(0, 0.012, 0, 1.6, 0.012, 36, CLOTH),
    // Cadres et détails
    deco(-4.1, 1.8, -8, 0.05, 0.9, 0.7, BRASS),
    deco(4.1, 1.8, 12, 0.05, 0.9, 0.7, BRASS),
    deco(-7.2, 1.2, 19.9, 0.05, 0.8, 0.6, BRASS),
    deco(-19.6, 1.0, 14, 0.05, 0.9, 1.3, 0x111111),
    deco(16, 1.4, -19.85, 0.9, 0.5, 0.05, 0x9aa7b2),
  ];
  // Élargissement sur X : murs et sols suivent la largeur, meubles et décors gardent leur taille
  const boxes = rawBoxes.map((b) => {
    const q = { ...b, p: [b.p[0] * XK, b.p[1], b.p[2]] };
    if (b.wall) q.s = [b.s[0] * XK, b.s[1], b.s[2]];
    return q;
  });
  const decor = rawDecor.map((d) => {
    const q = { ...d, p: [d.p[0] * XK, d.p[1], d.p[2]] };
    if (d.p[1] < 0.1) q.s = [d.s[0] * XK, d.s[1], d.s[2]]; // sols
    return q;
  });
  const sx = (x) => x * XK;
  return {
    id: 'maison',
    name: 'Maison (Celulle9)',
    bg: 0x0d0505,
    floor: 0x4c3424,
    floorTex: 'hardwood',
    ceilingTex: 'plaster',
    size: HS * 2,
    sizeX: HS * 2 * XK,
    sizeZ: HS * 2,
    fog: [40, 120],
    hemi: { color: 0xc8aa9a, ground: 0x5a4a43, intensity: 1.6 },
    sun: 0,
    lampColor: 0xffc090,
    lampIntensity: 42,
    decals: [
      { x: sx(-19.85), y: 1.4, z: 5, ry: Math.PI / 2, w: 0.9, h: 1.2, seed: 2 },
      { x: sx(19.85), y: 1.45, z: 8, ry: -Math.PI / 2, w: 0.95, h: 1.3, seed: 6 },
      { x: sx(-8), y: 1.35, z: 19.85, ry: Math.PI, w: 0.9, h: 1.1, seed: 10 },
      { x: sx(8), y: 1.45, z: -19.85, ry: 0, w: 0.9, h: 1.15, seed: 16 },
    ],
    ceiling: WH + 0.1,
    boxes,
    decor,
    lamps: [[-12, 2.8, 10], [-12, 2.8, -10], [0, 2.8, -2], [8, 2.8, -10], [12, 2.8, 10]].map(([x, y, z]) => [sx(x), y, z]),
    spawns: [[-16, 0, 16], [16, 0, -6], [-8, 0, -16], [8, 0, 8]].map(([x, y, z]) => [sx(x), y, z]),
    weapons: [
      { id: 'maison-1', pos: [sx(-14), 0, 2], weapon: 'smg' },
      { id: 'maison-2', pos: [sx(6), 0, -10], weapon: 'sniper' },
      { id: 'maison-3', pos: [sx(16), 0, 13], weapon: 'shotgun' },
      { id: 'maison-4', pos: [sx(-8), 0, -6], weapon: 'pistol' },
      { id: 'maison-5', pos: [0, 0, 0], weapon: 'smg' },
    ],
  };
}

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
