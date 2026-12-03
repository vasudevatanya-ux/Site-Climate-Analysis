'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { getFeatureCentroid, type BrownfieldCollection } from '@/lib/types'
import type { ThamesLine } from '@/lib/thames'
import {
  analysisDataset,
  analysisView,
  cellValue,
  getWhiteThreshold,
  nightColor,
  opennessColor,
  solarColor,
  temperatureColor,
  windColor,
  type AnalysisMode,
  type AttractorPoint,
  type SiteOpennessAnalysis,
} from '@/lib/analysis'

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const BASE_MAP_STYLE = {
  version: 8 as const,
  sources: {
    carto: {
      type: 'raster' as const,
      tiles: ['https://{a-c}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    },
  },
  layers: [{ id: 'carto-basemap', type: 'raster' as const, source: 'carto' }],
}

interface Map3DProps {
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

function setData(map: MapLibreMap, id: string, data: FeatureCollection | Feature | null) {
  ;(map.getSource(id) as GeoJSONSource | undefined)?.setData(data ?? EMPTY)
}

export default function Map3D({ data, thamesLine, selectedSiteId, onSelectSite, analysisMode, analysis, attractors, boundary }: Map3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const selectRef = useRef(onSelectSite)
  const [ready, setReady] = useState(false)
  const dataset = analysisDataset(analysisMode)
  const view = analysisView(analysisMode)

  useEffect(() => { selectRef.current = onSelectSite }, [onSelectSite])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = new maplibregl.Map({
      container: containerRef.current,
      // Keep the basemap inline so the app can render its own data even when the
      // optional remote vector style is unavailable or slow to respond.
      style: BASE_MAP_STYLE,
      center: [-0.1278, 51.5074],
      zoom: 12,
      pitch: 52,
      bearing: -18,
      maxPitch: 75,
      canvasContextAttributes: { antialias: true },
    })
    mapRef.current = map
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')

    map.on('load', () => {
      const labels = map.getStyle().layers?.find((layer: { type: string; layout?: Record<string, unknown>; id: string }) => layer.type === 'symbol' && layer.layout?.['text-field'])?.id
      map.addSource('osm-buildings', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' })
      map.addLayer({
        id: 'london-buildings-3d', type: 'fill-extrusion', source: 'osm-buildings', 'source-layer': 'building', minzoom: 13,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': '#d9dfe2',
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 15, ['coalesce', ['get', 'render_height'], 8]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
        },
      }, labels)

      map.addSource('thames', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'thames-line', type: 'line', source: 'thames', paint: { 'line-color': '#2563eb', 'line-width': 2.2, 'line-opacity': 0.62 } })
      map.addSource('sites', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'sites-fill', type: 'fill', source: 'sites', paint: { 'fill-color': '#d97a4f', 'fill-opacity': 0.28 } })
      map.addLayer({ id: 'sites-outline', type: 'line', source: 'sites', paint: { 'line-color': '#b5502c', 'line-width': 1.5 } })
      map.addSource('selected-site', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'selected-site-fill', type: 'fill', source: 'selected-site', paint: { 'fill-color': '#d97a4f', 'fill-opacity': 0.52 } })
      map.addLayer({ id: 'selected-site-outline', type: 'line', source: 'selected-site', paint: { 'line-color': '#1f2937', 'line-width': 3 } })
      map.addSource('grid', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'grid-fill', type: 'fill', source: 'grid', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'opacity'] } })
      map.addSource('attractors', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'attractor-dots', type: 'circle', source: 'attractors', paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': '#111827', 'circle-stroke-width': 1.5 } })
      map.addSource('boundary', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#00ddff', 'line-width': 2.5 } })
      map.on('mouseenter', 'sites-fill', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'sites-fill', () => { map.getCanvas().style.cursor = '' })
      map.on('click', 'sites-fill', (event: { features?: Array<{ properties?: Record<string, unknown> }> }) => {
        const id = event.features?.[0]?.properties?.siteId
        if (typeof id === 'string') selectRef.current(id)
      })
      setReady(true)
    })
    return () => { map.remove(); mapRef.current = null }
  }, [])

  const grid = useMemo<FeatureCollection>(() => {
    if (!analysis || view !== 'grid') return EMPTY
    const threshold = getWhiteThreshold(analysis, dataset)
    const colour = (value: number) => dataset === 'solar' ? solarColor(value, threshold) : dataset === 'wind' ? windColor(value, threshold) : dataset === 'temperature' ? temperatureColor(value, threshold) : dataset === 'night' ? nightColor(value, threshold) : opennessColor(value, threshold)
    return { type: 'FeatureCollection', features: analysis.features.map((cell) => {
      const value = cellValue(cell, dataset)
      return { ...cell, properties: { ...cell.properties, color: colour(value), opacity: 0.18 + value * 0.72 } }
    }) }
  }, [analysis, dataset, view])

  const attractorFeatures = useMemo<FeatureCollection>(() => ({ type: 'FeatureCollection', features: attractors.map((item) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [item.lon, item.lat] } })) }), [attractors])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    setData(map, 'sites', { type: 'FeatureCollection', features: data.features.map((site) => ({ ...site, properties: { ...site.properties, siteId: site.id } })) })
    setData(map, 'thames', thamesLine)
    setData(map, 'grid', grid)
    setData(map, 'attractors', attractorFeatures)
    setData(map, 'boundary', boundary)
  }, [ready, data, thamesLine, grid, attractorFeatures, boundary])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const site = data.features.find((item) => item.id === selectedSiteId) ?? null
    setData(map, 'selected-site', site)
    if (site) {
      const [lon, lat] = getFeatureCentroid(site)
      map.flyTo({ center: [lon, lat], zoom: 16, pitch: 62, bearing: -24, essential: true, duration: 900 })
    }
  }, [ready, data, selectedSiteId])

  return <div ref={containerRef} className="h-full w-full" aria-label="Interactive 3D map of London" />
}
