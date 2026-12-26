// Prépare le dossier docs/ pour GitHub Pages (Settings → Pages → Deploy from a branch → main / docs).
// Le client est copié tel quel, avec shared/ à côté, pour que ses chemins relatifs fonctionnent.
import { cp, rm, mkdir, writeFile } from 'node:fs/promises';

await rm('docs', { recursive: true, force: true });
await mkdir('docs', { recursive: true });
await cp('public', 'docs', { recursive: true });
await cp('shared', 'docs/shared', { recursive: true });
await writeFile('docs/.nojekyll', '');
console.log('docs/ prêt pour GitHub Pages');
