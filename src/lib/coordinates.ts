/**
 * Lecture de coordonnées saisies à la main (terrain, carnet, GPS de randonnée, SIG).
 *
 * Formats acceptés :
 *  - décimal WGS84 : « 41.91920, 8.73860 », « 41,9192 8,7386 », « 41.9192;8.7386 »
 *  - degrés minutes secondes : « 41°55'09.1"N 8°44'19.0"E », « N 41 55 09 E 8 44 19 »
 *  - degrés minutes décimales : « N 41°55.152' E 8°44.317' »
 *  - Lambert 93 (EPSG:2154), en mètres : « 1177600 6110400 » (X puis Y)
 * Si latitude et longitude sont inversées (longitude en premier), elles sont remises dans l'ordre
 * pour un point en Corse.
 */

export type CoordinateFormat = 'decimal' | 'dms' | 'lambert93'

export type ParsedCoordinates =
  | { ok: true; lat: number; lng: number; format: CoordinateFormat; swapped: boolean; message?: undefined }
  | { ok: false; message: string; lat?: undefined; lng?: undefined; format?: undefined; swapped?: undefined }

/** Emprise de la Corse (avec une petite marge pour les îlots et la côte). */
const CORSICA_BOUNDS = { minLat: 41.2, maxLat: 43.1, minLng: 8.4, maxLng: 9.7 }

export function isInCorsica(lat: number, lng: number): boolean {
  return (
    lat >= CORSICA_BOUNDS.minLat &&
    lat <= CORSICA_BOUNDS.maxLat &&
    lng >= CORSICA_BOUNDS.minLng &&
    lng <= CORSICA_BOUNDS.maxLng
  )
}

/** Lambert 93 (RGF93 / EPSG:2154) → WGS84 (écart RGF93/WGS84 négligeable, < 1 m). Formules IGN. */
export function lambert93ToWgs84(x: number, y: number): { lat: number; lng: number } {
  const n = 0.725607765053267
  const c = 11754255.426096
  const xs = 700000
  const ys = 12655612.049876
  const e = 0.0818191910428158
  const lon0 = (3 * Math.PI) / 180

  const dx = x - xs
  const dy = y - ys
  const r = Math.sqrt(dx * dx + dy * dy)
  const gamma = Math.atan(dx / -dy)
  const lng = lon0 + gamma / n
  const latIso = (-1 / n) * Math.log(Math.abs(r / c))

  let lat = 2 * Math.atan(Math.exp(latIso)) - Math.PI / 2
  for (let i = 0; i < 12; i++) {
    const sinLat = Math.sin(lat)
    const next =
      2 * Math.atan(Math.pow((1 + e * sinLat) / (1 - e * sinLat), e / 2) * Math.exp(latIso)) - Math.PI / 2
    if (Math.abs(next - lat) < 1e-12) {
      lat = next
      break
    }
    lat = next
  }
  return { lat: (lat * 180) / Math.PI, lng: (lng * 180) / Math.PI }
}

function validLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** Remet lat/lng dans l'ordre quand l'utilisateur a saisi « longitude, latitude » pour un point corse. */
function orderForCorsica(a: number, b: number): { lat: number; lng: number; swapped: boolean } {
  if (!isInCorsica(a, b) && isInCorsica(b, a)) return { lat: b, lng: a, swapped: true }
  return { lat: a, lng: b, swapped: false }
}

/** Degrés / minutes / secondes avec hémisphères (N/S/E/W/O). */
function parseDms(raw: string): ParsedCoordinates | null {
  const s = raw
    .toUpperCase()
    .replace(/[’′‘`´]/g, "'")
    .replace(/[″“”]/g, '"')
    .replace(/''/g, '"')
    .replace(/,(?=\d)/g, '.')
  if (!/[NSEWO°'"]/.test(s)) return null

  // Un bloc = [hémisphère] D [° ] [M [' ]] [S [" ]] [hémisphère]
  const re = /([NSEWO])?\s*(\d{1,3}(?:\.\d+)?)\s*°?\s*(?:(\d{1,2}(?:\.\d+)?)\s*'?\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*"?\s*)?([NSEWO])?/g
  const parts: { value: number; hemi?: string }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(s)) && parts.length < 2) {
    if (!m[2]) {
      re.lastIndex++
      continue
    }
    const deg = parseFloat(m[2])
    const min = m[3] ? parseFloat(m[3]) : 0
    const sec = m[4] ? parseFloat(m[4]) : 0
    if (min >= 60 || sec >= 60) return { ok: false, message: 'Minutes et secondes doivent être inférieures à 60.' }
    const hemi = m[1] || m[5]
    let value = deg + min / 60 + sec / 3600
    if (hemi === 'S' || hemi === 'W' || hemi === 'O') value = -value
    parts.push({ value, hemi })
  }
  if (parts.length !== 2) return null

  let lat = parts[0].value
  let lng = parts[1].value
  let swapped = false
  const firstIsLng = parts[0].hemi && 'EWO'.includes(parts[0].hemi)
  const secondIsLat = parts[1].hemi && 'NS'.includes(parts[1].hemi)
  if (firstIsLng || secondIsLat) {
    ;[lat, lng] = [lng, lat]
    swapped = false // ordre indiqué explicitement par les lettres : pas une correction
  } else if (!parts[0].hemi && !parts[1].hemi) {
    const ordered = orderForCorsica(lat, lng)
    lat = ordered.lat
    lng = ordered.lng
    swapped = ordered.swapped
  }
  if (!validLatLng(lat, lng)) return { ok: false, message: 'Coordonnées hors limites (latitude ±90°, longitude ±180°).' }
  return { ok: true, lat, lng, format: 'dms', swapped }
}

/** Extrait deux nombres, en gérant la virgule décimale française. */
function extractTwoNumbers(raw: string): [number, number] | null {
  const s = raw.trim()
  let tokens: string[]
  if (s.includes(';')) {
    tokens = s.split(';')
  } else if (/\d,\d/.test(s) && s.split(/\s+/).filter(Boolean).length === 2) {
    // « 41,9192 8,7386 » : virgules décimales, séparateur = espace
    tokens = s.split(/\s+/)
  } else if (s.includes(',')) {
    tokens = s.split(',')
  } else {
    tokens = s.split(/\s+/)
  }
  const nums = tokens
    .map((t) => t.trim().replace(/\s/g, '').replace(',', '.'))
    .filter(Boolean)
    .map(Number)
  if (nums.length !== 2 || nums.some((n) => !Number.isFinite(n))) return null
  return [nums[0], nums[1]]
}

export function parseCoordinates(input: string): ParsedCoordinates {
  const raw = (input ?? '').trim()
  if (!raw) return { ok: false, message: '' }

  const dms = parseDms(raw)
  if (dms) return dms

  const nums = extractTwoNumbers(raw)
  if (!nums) {
    return {
      ok: false,
      message: 'Format non reconnu. Exemples : 41.9192, 8.7386 · 41°55\'09"N 8°44\'19"E · Lambert 93 : 1177600 6110400',
    }
  }

  const [a, b] = nums
  // Lambert 93 : valeurs en mètres (X ≈ 100 000 – 1 300 000, Y ≈ 6 000 000 – 7 200 000)
  if (Math.abs(a) > 1000 || Math.abs(b) > 1000) {
    let x = a
    let y = b
    let swapped = false
    if (x > 6_000_000 && y < 2_000_000) {
      ;[x, y] = [y, x]
      swapped = true
    }
    if (x < 0 || x > 1_400_000 || y < 6_000_000 || y > 7_200_000) {
      return { ok: false, message: 'Valeurs en mètres non reconnues : attendu Lambert 93 (X ≈ 1 200 000, Y ≈ 6 100 000 en Corse).' }
    }
    const { lat, lng } = lambert93ToWgs84(x, y)
    return { ok: true, lat, lng, format: 'lambert93', swapped }
  }

  const ordered = orderForCorsica(a, b)
  if (!validLatLng(ordered.lat, ordered.lng)) {
    return { ok: false, message: 'Coordonnées hors limites (latitude ±90°, longitude ±180°).' }
  }
  return { ok: true, lat: ordered.lat, lng: ordered.lng, format: 'decimal', swapped: ordered.swapped }
}

export function formatLatLng(lat: number, lng: number, digits = 6): string {
  return `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`
}
