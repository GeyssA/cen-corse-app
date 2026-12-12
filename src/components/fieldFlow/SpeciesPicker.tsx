'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  binomialOf,
  normalizeForSearch,
  normalizeSpeciesName,
  parseSpeciesName,
  toStoredSpeciesName,
} from '@/lib/speciesName'

interface SpeciesEntry {
  stored: string
  vernacular: string | null
  scientific: string
  /** Texte de recherche (sans accents) */
  haystack: string
  /** Mots du nom, pour favoriser les correspondances en début de mot */
  words: string[]
  corse: boolean
}

interface SpeciesPickerProps {
  isLight: boolean
  /** Valeur du formulaire (nom_espece) */
  value: string
  onChange: (value: string) => void
  /** Espèces de Corse proposées en premier (badge « Corse ») */
  suggested?: string[]
  /** Référentiel du groupe (null = en cours de chargement) */
  referential: string[] | null
  /** Appelé au focus du champ (ex. faire défiler la modale) */
  onFocusInput?: () => void
}

const MAX_RESULTS = 60
const MIN_QUERY_FOR_BIG_LIST = 2

function buildIndex(suggested: string[], referential: string[]): SpeciesEntry[] {
  const byStored = new Map<string, SpeciesEntry>()
  const add = (raw: string, corse: boolean) => {
    const stored = normalizeSpeciesName(raw)
    if (!stored) return
    const existing = byStored.get(stored)
    if (existing) {
      if (corse) existing.corse = true
      return
    }
    const { vernacular, scientific } = parseSpeciesName(stored)
    const haystack = normalizeForSearch(`${vernacular ?? ''} ${scientific}`)
    byStored.set(stored, { stored, vernacular, scientific, haystack, words: haystack.split(/[\s'’-]+/), corse })
  }
  suggested.forEach((s) => add(s, true))
  referential.forEach((s) => add(s, false))
  return Array.from(byStored.values())
}

/** Score de pertinence (plus petit = meilleur), null si aucun lien avec la recherche. */
function score(entry: SpeciesEntry, tokens: string[], full: string): number | null {
  if (!tokens.every((t) => entry.haystack.includes(t))) return null
  let s = 30
  const v = entry.vernacular ? normalizeForSearch(entry.vernacular) : ''
  const sci = normalizeForSearch(entry.scientific)
  if (v === full || sci === full) s = 0
  else if (v.startsWith(full) || sci.startsWith(full)) s = 5
  else if (tokens.every((t) => entry.words.some((w) => w.startsWith(t)))) s = 12
  if (entry.corse) s -= 4
  // À pertinence égale, l'espèce avant ses sous-espèces, et les noms courts d'abord.
  return s + entry.scientific.split(' ').length * 0.5 + entry.stored.length / 1000
}

export default function SpeciesPicker({ isLight, value, onChange, suggested = [], referential, onFocusInput }: SpeciesPickerProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [subspInput, setSubspInput] = useState('')
  const [showSubspInput, setShowSubspInput] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const index = useMemo(() => buildIndex(suggested, referential ?? []), [suggested, referential])
  const loading = referential == null
  const selected = value.trim() ? parseSpeciesName(value) : null
  const selectedEntry = useMemo(() => {
    if (!value.trim()) return null
    const stored = normalizeSpeciesName(value)
    return index.find((e) => e.stored === stored) ?? null
  }, [index, value])

  // Fermer la liste au toucher en dehors
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [open])

  const q = normalizeForSearch(query)
  const tokens = q.split(/\s+/).filter(Boolean)
  const results = useMemo(() => {
    if (!q) return index.filter((e) => e.corse).slice(0, MAX_RESULTS)
    if (q.length < MIN_QUERY_FOR_BIG_LIST && index.length > 200) return []
    const scored: { e: SpeciesEntry; s: number }[] = []
    for (const e of index) {
      const s = score(e, tokens, q)
      if (s != null) scored.push({ e, s })
    }
    scored.sort((a, b) => a.s - b.s)
    return scored.slice(0, MAX_RESULTS).map((x) => x.e)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, q])
  const exactMatch = results.some(
    (e) => normalizeForSearch(e.stored) === q || normalizeForSearch(e.vernacular ?? '') === q || normalizeForSearch(e.scientific) === q
  )

  // Sous-espèces connues du binôme sélectionné (ex. Bufotes viridis → viridis, balearicus)
  const binomial = selected?.scientific ? binomialOf(selected.scientific) : ''
  const relatives = useMemo(() => {
    if (!binomial) return []
    return index
      .filter((e) => e.scientific !== binomial && binomialOf(e.scientific) === binomial)
      .sort((a, b) => a.scientific.localeCompare(b.scientific))
      .slice(0, 12)
  }, [index, binomial])
  const parentEntry = binomial ? index.find((e) => e.scientific === binomial) ?? null : null

  const choose = (stored: string) => {
    onChange(stored)
    setQuery('')
    setOpen(false)
    setShowSubspInput(false)
    setSubspInput('')
  }

  const addFreeName = () => {
    const name = query.trim().replace(/\s+/g, ' ')
    if (!name) return
    choose(name)
  }

  const addSubspecies = () => {
    const epithet = subspInput.trim().replace(/\s+/g, ' ')
    if (!epithet || !binomial) return
    const vernacular = parentEntry?.vernacular ?? selected?.vernacular ?? null
    choose(toStoredSpeciesName({ vernacular, scientific: `${binomial} ${epithet.toLowerCase()}` }))
  }

  const card = isLight ? 'border-teal-200 bg-teal-50/70' : 'border-teal-700/60 bg-teal-900/20'
  const muted = isLight ? 'text-gray-500' : 'text-gray-400'
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition ${
      active
        ? 'border-teal-600 bg-teal-600 text-white'
        : isLight
          ? 'border-gray-300 bg-white text-gray-700 hover:border-teal-400'
          : 'border-gray-600 bg-gray-800 text-gray-200 hover:border-teal-500'
    }`

  // ----- Espèce choisie : carte + sous-espèces -----
  if (selected && !open) {
    const isFree = !selectedEntry
    return (
      <div className="space-y-3">
        <div className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 ${card}`}>
          <div className="min-w-0 flex-1">
            {selected.vernacular && (
              <p className={`text-base font-semibold leading-snug ${isLight ? 'text-gray-900' : 'text-white'}`}>{selected.vernacular}</p>
            )}
            {selected.scientific && (
              <p className={`italic leading-snug ${selected.vernacular ? `text-sm ${muted}` : `text-base font-semibold ${isLight ? 'text-gray-900' : 'text-white'}`}`}>
                {selected.scientific}
              </p>
            )}
            <div className="mt-1 flex flex-wrap gap-1.5">
              {selectedEntry?.corse && (
                <span className={`rounded-full bg-emerald-600/15 px-2 py-0.5 text-[11px] font-semibold ${isLight ? 'text-emerald-700' : 'text-emerald-300'}`}>Corse</span>
              )}
              {isFree && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${isLight ? 'bg-amber-100 text-amber-800' : 'bg-amber-900/40 text-amber-200'}`}>
                  Nom hors liste
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setOpen(true)
              setTimeout(() => inputRef.current?.focus(), 0)
            }}
            className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${isLight ? 'bg-white text-teal-700 ring-1 ring-teal-200' : 'bg-gray-800 text-teal-200 ring-1 ring-teal-700'}`}
          >
            Changer
          </button>
        </div>

        {binomial && (
          <div>
            <p className={`mb-1.5 text-xs font-medium uppercase tracking-wide ${muted}`}>Sous-espèce</p>
            <div className="flex flex-wrap gap-2">
              {(parentEntry || relatives.length > 0) && (
                <button type="button" className={chip(selected.scientific === binomial)} onClick={() => choose(parentEntry?.stored ?? toStoredSpeciesName({ vernacular: selected.vernacular, scientific: binomial }))}>
                  Non précisée
                </button>
              )}
              {relatives.map((r) => (
                <button key={r.stored} type="button" className={chip(r.stored === normalizeSpeciesName(value))} onClick={() => choose(r.stored)}>
                  <span className="italic">{r.scientific.slice(binomial.length).trim()}</span>
                  {r.corse && <span className="ml-1 text-[10px] font-semibold opacity-80">Corse</span>}
                </button>
              ))}
              {selected.scientific !== binomial && !relatives.some((r) => r.scientific === selected.scientific) && (
                <span className={chip(true)}>
                  <span className="italic">{selected.scientific.slice(binomial.length).trim()}</span>
                </span>
              )}
              {!showSubspInput && (
                <button type="button" className={chip(false)} onClick={() => setShowSubspInput(true)}>
                  + Autre
                </button>
              )}
            </div>
            {showSubspInput && (
              <div className="mt-2 flex gap-2">
                <div className={`flex min-w-0 flex-1 items-center rounded-xl border px-3 ${isLight ? 'border-gray-300 bg-white' : 'border-gray-600 bg-gray-900'}`}>
                  <span className={`shrink-0 text-sm italic ${muted}`}>{binomial}&nbsp;</span>
                  <input
                    type="text"
                    value={subspInput}
                    onChange={(e) => setSubspInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addSubspecies()
                      }
                    }}
                    placeholder="sous-espèce"
                    autoFocus
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className={`min-w-0 flex-1 bg-transparent py-2.5 text-base italic outline-none ${isLight ? 'text-gray-900' : 'text-white'}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={addSubspecies}
                  disabled={!subspInput.trim()}
                  className="rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white disabled:opacity-40"
                >
                  Ajouter
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  // ----- Recherche -----
  const showFreeOption = query.trim().length > 0 && !exactMatch
  const tooShort = q.length > 0 && q.length < MIN_QUERY_FOR_BIG_LIST && index.length > 200

  return (
    <div ref={rootRef} className="space-y-2">
      <div className="relative">
        <svg className={`pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 ${muted}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 115 11a6 6 0 0112 0z" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => {
            setOpen(true)
            onFocusInput?.()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (results.length > 0 && q) choose(results[0].stored)
              else addFreeName()
            }
            if (e.key === 'Escape') setOpen(false)
          }}
          placeholder="Nom français ou latin…"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className={`w-full rounded-xl border py-3 pl-10 pr-10 text-base outline-none transition focus:ring-2 focus:ring-teal-500 ${
            isLight ? 'border-gray-300 bg-white text-gray-900 placeholder:text-gray-400' : 'border-gray-600 bg-gray-900 text-white placeholder:text-gray-500'
          }`}
        />
        {(query || value) && (
          <button
            type="button"
            onClick={() => {
              // 1er appui : efface la recherche ; 2e appui (champ vide) : retire l'espèce choisie
              if (query) {
                setQuery('')
                return
              }
              onChange('')
              setOpen(false)
            }}
            className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 ${isLight ? 'text-gray-400 hover:bg-gray-100' : 'text-gray-500 hover:bg-gray-700'}`}
            aria-label="Effacer"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {open && (
        <div className={`max-h-80 overflow-y-auto overscroll-contain rounded-xl border ${isLight ? 'border-gray-200 bg-white' : 'border-gray-700 bg-gray-900'}`}>
          {loading && <p className={`px-4 py-3 text-sm ${muted}`}>Chargement du référentiel…</p>}
          {!q && results.length > 0 && (
            <p className={`px-4 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Espèces de Corse</p>
          )}
          {!q && results.length === 0 && !loading && (
            <p className={`px-4 py-3 text-sm ${muted}`}>Tapez au moins 2 lettres du nom français ou latin.</p>
          )}
          {tooShort && <p className={`px-4 py-3 text-sm ${muted}`}>Encore une lettre…</p>}
          {results.map((e) => (
            <button
              key={e.stored}
              type="button"
              onClick={() => choose(e.stored)}
              className={`flex w-full items-center gap-3 border-b px-4 py-2.5 text-left last:border-0 ${
                isLight ? 'border-gray-100 hover:bg-teal-50 active:bg-teal-100' : 'border-gray-800 hover:bg-gray-800 active:bg-gray-700'
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[15px] font-medium ${isLight ? 'text-gray-900' : 'text-gray-100'}`}>
                  {e.vernacular ?? <span className="italic">{e.scientific}</span>}
                </span>
                {e.vernacular && <span className={`block truncate text-sm italic ${muted}`}>{e.scientific}</span>}
              </span>
              {e.corse && (
                <span className={`shrink-0 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[11px] font-semibold ${isLight ? 'text-emerald-700' : 'text-emerald-300'}`}>Corse</span>
              )}
            </button>
          ))}
          {q && !tooShort && results.length === 0 && !loading && (
            <p className={`px-4 py-3 text-sm ${muted}`}>Aucune espèce trouvée pour « {query.trim()} ».</p>
          )}
          {showFreeOption && !tooShort && (
            <button
              type="button"
              onClick={addFreeName}
              className={`flex w-full items-center gap-2 px-4 py-3 text-left text-[15px] font-medium ${
                isLight ? 'bg-amber-50 text-amber-900 hover:bg-amber-100' : 'bg-amber-900/20 text-amber-100 hover:bg-amber-900/40'
              }`}
            >
              <span className="text-lg leading-none">＋</span>
              <span className="min-w-0 flex-1">
                Ajouter « <span className="font-semibold">{query.trim()}</span> »
                <span className={`block text-xs font-normal ${isLight ? 'text-amber-800/80' : 'text-amber-200/80'}`}>Nom absent de la liste (sous-espèce, espèce rare…)</span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
