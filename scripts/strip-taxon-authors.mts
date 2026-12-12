/**
 * Retire les auteurs/années des noms de public/taxon/species-by-group.json
 * (« Crapaud vert - Bufotes viridis (Laurenti, 1768) » → « Crapaud vert - Bufotes viridis »),
 * supprime les doublons créés et trie la liste. Fichier plus léger, listes plus lisibles.
 *
 * À relancer après chaque régénération du référentiel (scripts/rebuild-taxon-filtered.cjs) :
 *   node scripts/strip-taxon-authors.mts        (Node 22.18+ / 24 : TypeScript natif)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeSpeciesName } from '../src/lib/speciesName.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const file = path.join(here, '../public/taxon/species-by-group.json')
const before = fs.statSync(file).size
const data: Record<string, string[]> = JSON.parse(fs.readFileSync(file, 'utf8'))

const out: Record<string, string[]> = {}
for (const [group, list] of Object.entries(data)) {
  const unique = new Set(list.map((name) => normalizeSpeciesName(name)).filter(Boolean))
  out[group] = Array.from(unique).sort((a, b) => a.localeCompare(b, 'fr'))
  console.log(`${group.padEnd(14)} ${String(list.length).padStart(6)} → ${out[group].length}`)
}
fs.writeFileSync(file, JSON.stringify(out))
console.log(`species-by-group.json : ${(before / 1e6).toFixed(2)} Mo → ${(fs.statSync(file).size / 1e6).toFixed(2)} Mo`)
