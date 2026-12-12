const fs = require('fs');
const path = require('path');

/**
 * Retire du build natif (out/) les fichiers inutiles dans l'app Android/iOS,
 * pour alléger le téléchargement depuis les stores. Ils restent servis par la version web (Vercel).
 *  - Rapport d'activité (11 Mo) : ouvert depuis l'URL web (voir AproposSoutenirTab.tsx).
 *  - Sources des icônes : utilisées seulement par les scripts de génération d'icônes.
 */
const outDir = path.join(__dirname, '../out');
const WEB_ONLY = [
  'Rapport_activite_2024_compressed.pdf',
  'logo_app.png',
  'logo_app',
  'playstore-icon.png',
];

if (!fs.existsSync(outDir)) {
  console.warn('⚠️  Dossier out/ introuvable : rien à alléger.');
  process.exit(0);
}

let freed = 0;
for (const rel of WEB_ONLY) {
  const target = path.join(outDir, rel);
  if (!fs.existsSync(target)) continue;
  const stat = fs.statSync(target);
  const size = stat.isDirectory()
    ? fs.readdirSync(target).reduce((sum, f) => sum + fs.statSync(path.join(target, f)).size, 0)
    : stat.size;
  fs.rmSync(target, { recursive: true, force: true });
  freed += size;
  console.log(`🗑️  ${rel} retiré du build natif`);
}
console.log(`✅ Build natif allégé de ${(freed / 1024 / 1024).toFixed(1)} Mo`);
