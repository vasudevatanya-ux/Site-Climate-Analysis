'use client'

import { useEffect, useMemo, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Circle, CircleMarker, GeoJSON as GeoJSONLayer, MapContainer, Pane, TileLayer } from 'react-leaflet'
import L, { type LatLng, type PathOptions } from 'leaflet'
import type { Feature, Geometry, MultiPolygon, Polygon } from 'geojson'
import type { BrownfieldCollection, BrownfieldFeature } from '@/lib/types'
import type { ThamesLine } from '@/lib/thames'
import {
  ATTRACTOR_RADIUS_METRES,
  HIGH_OPENNESS_THRESHOLD,
  INTENSITY_THRESHOLD,
  analysisDataset,
  analysisView,
  cellCenter,
  cellValue,
  circleColor,
  circleRadiusMetres,
  getWhiteThreshold,
  monochromeColor,
  nightColor,
  opennessColor,
  solarColor,
  temperatureColor,
  windColor,
  type AnalysisMode,
  type AttractorPoint,
  type OpennessCell,
  type SiteOpennessAnalysis,
} from '@/lib/analysis'
import SitePopup from './SitePopup'

const LONDON_CENTER: [number, number] = [51.5074, -0.1278]
const LONDON_ZOOM = 11

const LIGHT_TILES = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
const DARK_TILES = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'

const BASE_STYLE: PathOptions = {
  color: '#b5502c',
  weight: 1.5,
  fillColor: '#d97a4f',
  fillOpacity: 0.25,
}

const HOVER_STYLE: PathOptions = { weight: 2.5, fillOpacity: 0.45 }
const SELECTED_STYLE: PathOptions = { color: '#1f2937', weight: 3, fillOpacity: 0.5 }
const THAMES_STYLE: PathOptions = { color: '#2563eb', weight: 2, opacity: 0.55, fillOpacity: 0 }
const ATTRACTOR_RING_STYLE: PathOptions = { color: '#ffffff', weight: 1.5, dashArray: '4 4', fill: false }
const ATTRACTOR_DOT_STYLE_MONO: PathOptions = { color: '#ffffff', weight: 1, fillColor: '#000000', fillOpacity: 1 }
const ATTRACTOR_DOT_STYLE_PINK: PathOptions = { color: '#ff69b4', weight: 1, fillColor: '#ff69b4', fillOpacity: 1 }
const ATTRACTOR_DOT_STYLE_PINK_SOFT: PathOptions = { color: '#ff69b4', weight: 0, fillColor: '#ff69b4', fillOpacity: 0.55 }

function attractorDotStyle(mode: AnalysisMode): PathOptions {
  const view = analysisView(mode)
  if (view === 'intensity') return ATTRACTOR_DOT_STYLE_PINK
  if (view === 'boundaries') return ATTRACTOR_DOT_STYLE_PINK_SOFT
  return ATTRACTOR_DOT_STYLE_MONO
}

function attractorDotRadius(mode: AnalysisMode): number {
  return analysisView(mode) === 'boundaries' ? 7 : 4
}

// Matches the reference's darker outline on a black canvas — a bright cyan reads clearly against
// both the light and dark basemap tiles this app supports.
function boundaryStyle(): PathOptions {
  return { color: '#00ddff', weight: 2, fill: false, opacity: 0.9 }
}

interface MapProps {
  data: BrownfieldCollection
  thamesLine: ThamesLine | null
  selectedSiteId: string | null
  onSelectSite: (id: string | null) => void
  darkMode: boolean
  analysisMode: AnalysisMode
  analysis: SiteOpennessAnalysis | null
  attractors: AttractorPoint[]
  boundary: Feature<Polygon | MultiPolygon> | null
}

export default function MapView({
  data,
  thamesLine,
  selectedSiteId,
  onSelectSite,
  darkMode,
  analysisMode,
  analysis,
  attractors,
  boundary,
}: MapProps) {
  const mapRef = useRef<L.Map | null>(null)
  const geoJsonRef = useRef<L.GeoJSON | null>(null)
  const popupRootsRef = useRef<Map<string, Root>>(new Map())
  const popupContainersRef = useRef<Map<string, HTMLDivElement>>(new Map())
  const selectedIdRef = useRef<string | null>(selectedSiteId)
  const analysisModeRef = useRef<AnalysisMode>(analysisMode)

  useEffect(() => {
    selectedIdRef.current = selectedSiteId
  }, [selectedSiteId])

  useEffect(() => {
    analysisModeRef.current = analysisMode
  }, [analysisMode])

  // The attractors/intensity/boundaries views draw circles/outlines on top of the site polygon —
  // a coloured site fill underneath shifts their apparent colour, so the selected site's fill is
  // dropped (outline kept) whenever one of them is active, for either dataset.
  function selectedStyle(mode: AnalysisMode): PathOptions {
    const view = analysisView(mode)
    return view === 'attractors' || view === 'intensity' || view === 'boundaries'
      ? { ...BASE_STYLE, ...SELECTED_STYLE, fillOpacity: 0 }
      : { ...BASE_STYLE, ...SELECTED_STYLE }
  }

  useEffect(() => {
    const popupRoots = popupRootsRef.current
    const popupContainers = popupContainersRef.current
    return () => {
      popupRoots.forEach((root) => root.unmount())
      popupRoots.clear()
      popupContainers.clear()
    }
  }, [data])

  const geoJsonKey = useMemo(() => data.features.map((feature) => feature.id).join('|'), [data])


  function styleFeature(feature?: Feature<Geometry, unknown>): PathOptions {
    if (feature && (feature as BrownfieldFeature).id === selectedIdRef.current) {
      return selectedStyle(analysisMode)
    }
    return BASE_STYLE
  }

  function pointToLayer(_feature: Feature<Geometry, unknown>, latlng: LatLng) {
    return L.circleMarker(latlng, {
      radius: 7,
      ...BASE_STYLE,
    })
  }

  function onEachFeature(feature: Feature<Geometry, unknown>, layer: L.Layer) {
    const brownfieldFeature = feature as BrownfieldFeature

    layer.bindPopup(
      () => {
        let container = popupContainersRef.current.get(brownfieldFeature.id)
        let root = popupRootsRef.current.get(brownfieldFeature.id)
        if (!container || !root) {
          container = document.createElement('div')
          root = createRoot(container)
          popupContainersRef.current.set(brownfieldFeature.id, container)
          popupRootsRef.current.set(brownfieldFeature.id, root)
        }
        root.render(<SitePopup feature={brownfieldFeature} />)
        return container
      },
      { maxWidth: 320, className: 'brownfield-popup' }
    )

    layer.on('mouseover', () => {
      ;(layer as L.Path).setStyle(HOVER_STYLE)
    })
    layer.on('mouseout', () => {
      const isSelected = brownfieldFeature.id === selectedIdRef.current
      ;(layer as L.Path).setStyle(isSelected ? selectedStyle(analysisModeRef.current) : BASE_STYLE)
    })
    layer.on('click', () => {
      onSelectSite(brownfieldFeature.id)
    })
  }

  useEffect(() => {
    const geoJsonInstance = geoJsonRef.current
    if (!geoJsonInstance) return

    geoJsonInstance.eachLayer((layer) => {
      const pathLayer = layer as L.Path & { feature?: BrownfieldFeature }
      const feature = pathLayer.feature
      if (!feature) return

      const isSelected = feature.id === selectedSiteId
      pathLayer.setStyle(isSelected ? selectedStyle(analysisMode) : BASE_STYLE)
    })
  }, [selectedSiteId, analysisMode])

  useEffect(() => {
    const geoJsonInstance = geoJsonRef.current
    if (!geoJsonInstance) return

    geoJsonInstance.eachLayer((layer) => {
      const pathLayer = layer as L.Path & { feature?: BrownfieldFeature }
      const feature = pathLayer.feature
      if (!feature || feature.id !== selectedSiteId) return

      pathLayer.openPopup()
      const boundedLayer = layer as L.Path & { getBounds?: () => L.LatLngBounds; getLatLng?: () => LatLng }
      if (typeof boundedLayer.getBounds === 'function') {
        mapRef.current?.flyToBounds(boundedLayer.getBounds(), { maxZoom: 16, duration: 0.5 })
      } else if (typeof boundedLayer.getLatLng === 'function') {
        mapRef.current?.flyTo(boundedLayer.getLatLng(), 16, { duration: 0.5 })
      }
    })
  }, [selectedSiteId])

  const dataset = analysisDataset(analysisMode)
  const view = analysisView(analysisMode)

  const gridWhiteThreshold = useMemo(() => {
    if (view !== 'grid' || !analysis) return 1
    return getWhiteThreshold(analysis, dataset)
  }, [view, dataset, analysis])

  type GridCellProps = { openness?: number; solar?: number; wind?: number; temperature?: number; night?: number }

  function gridCellValue(props: GridCellProps | undefined, fallback: number): number {
    if (dataset === 'solar') return props?.solar ?? fallback
    if (dataset === 'wind') return props?.wind ?? fallback
    if (dataset === 'temperature') return props?.temperature ?? fallback
    if (dataset === 'night') return props?.night ?? fallback
    return props?.openness ?? fallback
  }

  function gridColorFn() {
    if (dataset === 'solar') return solarColor
    if (dataset === 'wind') return windColor
    if (dataset === 'temperature') return temperatureColor
    if (dataset === 'night') return nightColor
    return opennessColor
  }

  function styleGridCell(feature?: Feature<Geometry, unknown>): PathOptions {
    const props = feature?.properties as GridCellProps | undefined
    const value = gridCellValue(props, 0.5)
    return {
      stroke: false,
      fillColor: gridColorFn()(value, gridWhiteThreshold),
      fillOpacity: 0.15 + value * 0.7,
    }
  }

  function styleMonochromeCell(feature?: Feature<Geometry, unknown>): PathOptions {
    const props = feature?.properties as GridCellProps | undefined
    const value = gridCellValue(props, HIGH_OPENNESS_THRESHOLD)
    const t = Math.max(0, Math.min(1, (value - HIGH_OPENNESS_THRESHOLD) / (1 - HIGH_OPENNESS_THRESHOLD)))
    return {
      stroke: false,
      fillColor: monochromeColor(value),
      fillOpacity: 0.3 + t * 0.6,
    }
  }

  const highCells = useMemo(() => {
    if (view !== 'attractors' || !analysis) return null
    return {
      type: 'FeatureCollection' as const,
      features: analysis.features.filter((f) => cellValue(f, dataset) >= HIGH_OPENNESS_THRESHOLD),
    }
  }, [view, dataset, analysis])

  const highCellPoints = useMemo(() => {
    if ((view !== 'intensity' && view !== 'boundaries') || !analysis) return []
    return analysis.features
      .filter((f) => cellValue(f, dataset) >= INTENSITY_THRESHOLD)
      .map((f: OpennessCell) => {
        const [lon, lat] = cellCenter(f)
        return { lat, lon, openness: cellValue(f, dataset) }
      })
  }, [view, dataset, analysis])

  return (
    <div className="relative h-full w-full">
      <MapContainer center={LONDON_CENTER} zoom={LONDON_ZOOM} className="h-full w-full" preferCanvas ref={mapRef}>
        <TileLayer url={darkMode ? DARK_TILES : LIGHT_TILES} attribution={TILE_ATTRIBUTION} />
        {/* The dot markers are always interactive={false}, so this pane never needs to receive
            pointer events — without pointer-events: none, its (empty but full-viewport) canvas
            would sit above the site polygons' pane and swallow every click on the map. */}
        <Pane name="attractor-dots" style={{ zIndex: 410, pointerEvents: 'none' }} />
        {thamesLine && <GeoJSONLayer data={thamesLine} style={THAMES_STYLE} interactive={false} />}
        <GeoJSONLayer
          key={geoJsonKey}
          data={data}
          style={styleFeature}
          pointToLayer={pointToLayer}
          onEachFeature={onEachFeature}
          ref={geoJsonRef}
        />
        {view === 'grid' && analysis && (
          <GeoJSONLayer key={`grid-${dataset}-${selectedSiteId}`} data={analysis} style={styleGridCell} interactive={false} />
        )}
        {view === 'attractors' && highCells && (
          <GeoJSONLayer key={`high-${dataset}-${selectedSiteId}`} data={highCells} style={styleMonochromeCell} interactive={false} />
        )}
        {(view === 'intensity' || view === 'boundaries') &&
          highCellPoints.map((cell, i) => (
            <Circle
              key={`intensity-${i}`}
              center={[cell.lat, cell.lon]}
              radius={circleRadiusMetres(cell.openness)}
              pathOptions={{
                stroke: false,
                fillColor: circleColor(cell.openness),
                fillOpacity: view === 'boundaries' ? 0.3 : 0.9,
              }}
              interactive={false}
            />
          ))}
        {view === 'boundaries' && boundary && (
          <GeoJSONLayer key={`boundary-${dataset}-${selectedSiteId}`} data={boundary} style={boundaryStyle} interactive={false} />
        )}
        {(view === 'attractors' || view === 'intensity') &&
          attractors.map((a, i) => (
            <Circle
              key={`ring-${i}`}
              center={[a.lat, a.lon]}
              radius={ATTRACTOR_RADIUS_METRES}
              pathOptions={ATTRACTOR_RING_STYLE}
              interactive={false}
            />
          ))}
        {(view === 'attractors' || view === 'intensity' || view === 'boundaries') &&
          attractors.map((a, i) => (
            <CircleMarker
              key={`dot-${i}`}
              center={[a.lat, a.lon]}
              radius={attractorDotRadius(analysisMode)}
              pane="attractor-dots"
              pathOptions={attractorDotStyle(analysisMode)}
              interactive={false}
            />
          ))}
      </MapContainer>
    </div>
  )
}
