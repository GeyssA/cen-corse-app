'use client'

import { useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { createPickedPositionIcon } from '@/lib/mapIcons'
import { BASE_LAYERS, type BaseLayerId } from '@/components/MapControls'

interface CoordinatesPreviewMapProps {
  lat: number
  lng: number
  /** Couleur du cadre (clair / sombre) */
  isLight: boolean
}

/** Recentre la carte à chaque nouveau point saisi. */
function FollowPoint({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap()
  useEffect(() => {
    map.setView([lat, lng], Math.max(map.getZoom(), 14), { animate: true })
  }, [map, lat, lng])
  return null
}

/** Mini-carte d'aperçu : montre où tombe le point saisi (plan ou satellite). */
export default function CoordinatesPreviewMap({ lat, lng, isLight }: CoordinatesPreviewMapProps) {
  const icon = useMemo(() => createPickedPositionIcon(), [])
  const [layer, setLayer] = useState<BaseLayerId>('osm')
  const options: { id: BaseLayerId; label: string }[] = [
    { id: 'osm', label: 'Plan' },
    { id: 'satellite', label: 'Satellite' },
  ]

  return (
    <div className={`relative h-48 w-full overflow-hidden rounded-xl border ${isLight ? 'border-teal-200' : 'border-teal-700/60'}`}>
      <MapContainer
        center={[lat, lng]}
        zoom={14}
        className="h-full w-full z-0"
        scrollWheelZoom={false}
      >
        <TileLayer key={layer} url={BASE_LAYERS[layer].url} attribution={BASE_LAYERS[layer].attribution} />
        <Marker position={[lat, lng]} icon={icon} />
        <FollowPoint lat={lat} lng={lng} />
      </MapContainer>
      <div className="absolute right-2 top-2 z-[400] flex overflow-hidden rounded-lg border border-black/10 bg-white/95 text-xs font-medium shadow">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => setLayer(o.id)}
            className={`px-2.5 py-1.5 ${layer === o.id ? 'bg-teal-600 text-white' : 'text-gray-700'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
