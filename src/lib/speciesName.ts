/**
 * Noms d'espèces : le référentiel (TAXREF) et les anciennes saisies sont au format
 *   « Nom vernaculaire - Genre espèce [sous-espèce] Auteur, année »
 * L'app enregistre désormais « Nom vernaculaire - Genre espèce [sous-espèce] » (sans auteur)
 * et affiche « Nom vernaculaire (Genre espèce) ».
 */

export interface SpeciesNameParts {
  /** Nom français, s'il existe */
  vernacular: string | null
  /** Nom scientifique sans auteur (binôme ou trinôme) */
  scientific: string
  /** Auteur et année retirés, pour information */
  author: string | null
}

/** Rangs infraspécifiques qui font partie du nom (et non de l'auteur). */
const RANK_MARKERS = new Set(['subsp.', 'ssp.', 'var.', 'f.', 'subvar.', 'cv.', 'x', '×'])
/** Mots en minuscules qui commencent une autorité (« de Lamarck », « auct. non L. », « sensu lato »…). */
const AUTHOR_PARTICLES = new Set(['de', 'del', 'della', 'des', 'du', 'van', 'von', 'der', 'den', 'la', 'le', 'auct.', 'sensu', 'non', 'nom.', 'ex', 'in', 'emend.', 'sp.', 'spp.'])
const EPITHET_RE = /^[a-zàâäéèêëïîôöùûüç][a-zàâäéèêëïîôöùûüç-]*$/

/** Retire l'auteur (et l'année) d'un nom scientifique. */
export function stripAuthor(scientific: string): { name: string; author: string | null } {
  const tokens = scientific.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return { name: '', author: null }
  // Hybride intergénérique : « x Genre espèce »
  const hybrid = (tokens[0] === 'x' || tokens[0] === '×') && tokens.length > 1
  const kept: string[] = hybrid ? [tokens[0], tokens[1]] : [tokens[0]] // Genre
  let i = hybrid ? 2 : 1
  for (; i < tokens.length; i++) {
    const t = tokens[i]
    if (RANK_MARKERS.has(t)) {
      kept.push(t)
      continue
    }
    if (AUTHOR_PARTICLES.has(t)) break
    if (!EPITHET_RE.test(t)) break
    kept.push(t)
  }
  // Un rang orphelin en fin de nom (« Genre espèce subsp. ») n'a pas de sens : on le retire.
  while (kept.length > 1 && RANK_MARKERS.has(kept[kept.length - 1])) kept.pop()
  const author = tokens.slice(i).join(' ').trim()
  return { name: kept.join(' '), author: author || null }
}

/** Nettoie un nom vernaculaire du référentiel (« -Saxifrage », « "Genévrier" »). */
function cleanVernacular(v: string): string {
  return v.replace(/^[\s"'«»\-–]+|[\s"'«»]+$/g, '').trim()
}

function looksScientific(s: string): boolean {
  const first = s.trim().replace(/^[x×]\s+/, '').split(/\s+/)
  return first.length >= 2 && /^[A-Z][a-zë-]+$/.test(first[0]) && EPITHET_RE.test(first[1])
}

export function parseSpeciesName(raw: string | null | undefined): SpeciesNameParts {
  const source = (raw ?? '').trim()
  if (!source) return { vernacular: null, scientific: '', author: null }

  const sep = source.indexOf(' - ')
  if (sep >= 0) {
    const left = cleanVernacular(source.slice(0, sep))
    const right = source.slice(sep + 3).trim()
    if (looksScientific(right)) {
      const { name, author } = stripAuthor(right)
      return { vernacular: left || null, scientific: name, author }
    }
  }
  if (looksScientific(source)) {
    const { name, author } = stripAuthor(source)
    return { vernacular: null, scientific: name, author }
  }
  // Nom libre (ex. « Lézard » ou nom vernaculaire seul) : gardé tel quel.
  return { vernacular: source, scientific: '', author: null }
}

/** Valeur enregistrée en base : « Vernaculaire - Scientifique » (sans auteur). */
export function toStoredSpeciesName(parts: { vernacular: string | null; scientific: string }): string {
  const v = parts.vernacular?.trim()
  const s = parts.scientific.trim()
  if (v && s) return `${v} - ${s}`
  return s || v || ''
}

/** Version sans auteur d'une valeur existante (anciennes saisies). */
export function normalizeSpeciesName(raw: string | null | undefined): string {
  const parts = parseSpeciesName(raw)
  return toStoredSpeciesName(parts) || (raw ?? '').trim()
}

/** Affichage : « Nom vernaculaire (Nom scientifique) », ou le seul nom disponible. */
export function formatSpeciesLabel(raw: string | null | undefined, empty = 'Espèce non renseignée'): string {
  const { vernacular, scientific } = parseSpeciesName(raw)
  if (vernacular && scientific) return `${vernacular} (${scientific})`
  return scientific || vernacular || empty
}

/** Minuscules sans accents, pour la recherche (« lezard » trouve « Lézard »). */
export function normalizeForSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .trim()
}

/** Binôme « Genre espèce » d'un nom scientifique (pour retrouver ses sous-espèces). */
export function binomialOf(scientific: string): string {
  return scientific
    .split(/\s+/)
    .filter((t) => !RANK_MARKERS.has(t))
    .slice(0, 2)
    .join(' ')
}
