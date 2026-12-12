'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { parseCoordinates, isInCorsica, formatLatLng } from '@/lib/coordinates'

const CoordinatesPreviewMap = dynamic(() => import('./CoordinatesPreviewMap'), {
  ssr: false,
  loading: () => <div className="h-48 w-full animate-pulse rounded-xl bg-gray-200/60 dark:bg-gray-800" />,
})

const FORMAT_LABEL = {
  decimal: 'degrés décimaux',
  dms: 'degrés, minutes, secondes',
  lambert93: 'Lambert 93 converti en GPS',
} as const

interface CoordinatesEntryProps {
  isLight: boolean
  latitude: number | null
  longitude: number | null
  onApply: (lat: number, lng: number) => void
  /** Ouvre la grande carte pour ajuster le point. */
  onOpenMap: () => void
}

/**
 * Saisie manuelle de coordonnées + aperçu sur carte.
 * Affiche aussi l'aperçu du point déjà enregistré (GPS ou carte) pour vérifier où il tombe.
 */
export default function CoordinatesEntry({ isLight, latitude, longitude, onApply, onOpenMap }: CoordinatesEntryProps) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const parsed = useMemo(() => parseCoordinates(text), [text])

  const hasSaved = latitude != null && longitude != null
  const typedPoint = parsed.ok ? { lat: parsed.lat, lng: parsed.lng } : null
  const previewPoint = typedPoint ?? (hasSaved ? { lat: latitude, lng: longitude } : null)
  const typedIsSaved =
    typedPoint != null &&
    hasSaved &&
    Math.abs(typedPoint.lat - latitude) < 1e-7 &&
    Math.abs(typedPoint.lng - longitude) < 1e-7

  const inputClass = `w-full rounded-xl border px-3.5 py-3 text-base font-mono outline-none transition focus:ring-2 focus:ring-teal-500 ${
    isLight ? 'border-gray-300 bg-white text-gray-900 placeholder:text-gray-400' : 'border-gray-600 bg-gray-900 text-white placeholder:text-gray-500'
  }`
  const muted = isLight ? 'text-gray-500' : 'text-gray-400'

  const apply = () => {
    if (!parsed.ok) return
    onApply(parsed.lat, parsed.lng)
    setText('')
    setOpen(false)
  }

  return (
    <div className="space-y-3">
      {previewPoint && (
        <div className="space-y-1.5">
          <CoordinatesPreviewMap lat={previewPoint.lat} lng={previewPoint.lng} isLight={isLight} />
          <p className={`text-xs ${muted}`}>
            {typedPoint && !typedIsSaved ? 'Aperçu du point saisi (pas encore validé)' : 'Point enregistré'}
            {' · '}
            <button type="button" onClick={onOpenMap} className="font-medium text-teal-600 underline underline-offset-2">
              ajuster sur la grande carte
            </button>
          </p>
        </div>
      )}

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-3 text-base font-medium ${
            isLight ? 'border-teal-300 text-teal-700 hover:bg-teal-50' : 'border-teal-600/70 text-teal-200 hover:bg-teal-900/30'
          }`}
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          Saisir des coordonnées
        </button>
      ) : (
        <div className={`space-y-2 rounded-xl border p-3 ${isLight ? 'border-gray-200 bg-gray-50' : 'border-gray-700 bg-gray-800/50'}`}>
          <label htmlFor="coords-input" className={`block text-sm font-medium ${isLight ? 'text-gray-700' : 'text-gray-200'}`}>
            Coordonnées
          </label>
          <input
            id="coords-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                apply()
              }
            }}
            placeholder="41.9192, 8.7386"
            className={inputClass}
            autoFocus
          />
          {text.trim() === '' ? (
            <p className={`text-xs leading-relaxed ${muted}`}>
              GPS décimal (41.9192, 8.7386), degrés-minutes-secondes (41°55&apos;09&quot;N 8°44&apos;19&quot;E) ou Lambert 93
              (1177600 6110400).
            </p>
          ) : parsed.ok ? (
            <p className={`text-xs leading-relaxed ${isLight ? 'text-teal-700' : 'text-teal-300'}`}>
              ✓ {formatLatLng(parsed.lat, parsed.lng)} · {FORMAT_LABEL[parsed.format]}
              {parsed.swapped && ' · latitude et longitude remises dans l’ordre'}
              {!isInCorsica(parsed.lat, parsed.lng) && (
                <span className={`block font-medium ${isLight ? 'text-amber-700' : 'text-amber-300'}`}>
                  ⚠ Ce point est hors de Corse : vérifiez la saisie.
                </span>
              )}
            </p>
          ) : (
            <p className={`text-xs leading-relaxed ${isLight ? 'text-red-600' : 'text-red-300'}`}>{parsed.message}</p>
          )}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setText('')
                setOpen(false)
              }}
              className={`min-h-11 rounded-xl px-4 text-sm font-medium ${isLight ? 'bg-gray-200 text-gray-700' : 'bg-gray-700 text-gray-200'}`}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!parsed.ok}
              className="min-h-11 flex-1 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Utiliser ces coordonnées
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
