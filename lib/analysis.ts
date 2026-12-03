import * as turf from '@turf/turf'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import { getExteriorRings, type BrownfieldFeature } from './types'
import { distanceToThamesMetres, type ThamesLine } from './thames'

export const GRID_CELL_METRES = 20
export const ATTRACTOR_RADIUS_METRES = 20
export const HIGH_OPENNESS_THRESHOLD = 0.6
// Separate, higher cutoff for the "intensity field"/"boundaries" circles — a stricter slice than
// the black/white attractor-mode squares above, per the "0.7-1" request for those views.
export const INTENSITY_THRESHOLD = 0.7
// Both the attractor-point count and the "white" cutoff on the openness grid are drawn from the
// same top slice of a site's cells, so the two features read as one consistent idea of "hottest 5%".
export const TOP_OPENNESS_PERCENT = 0.05

// Cap on candidate cells scanned (bounding-box cols*rows), checked *before* fetching buildings.
// An elongated/linear site (e.g. a former rail corridor) can have a large bounding box relative
// to its true area without producing many candidate cells (grid stays narrow in one dimension),
// so this only meaningfully limits sites that are large in both dimensions — comfortably covers
// a compact site up to ~180ha (a 45ha site is ~1,100 candidates) while rejecting rare, very large
// outliers (multiple hundreds of ha) whose building fetch + cell count would be heavy to render.
const MAX_CANDIDATE_CELLS = 5_000
const ATTRACTOR_MIN_DIST_METRES = GRID_CELL_METRES * 2
// Wide enough that the solar-exposure distance-to-nearest-building metric (see
// nearestBuildingDistanceMetres) has real buildings to measure against even for cells in the
// middle of a large open site — a tight buffer would leave those cells with no candidates and a
// flat, meaningless distance field. The area-based urbanDensity used by openness is unaffected by
// the extra buildings since it only counts ones whose centroid falls inside the site's own grid.
const BUILDING_BUFFER_METRES = 150
// Railways are far sparser than buildings, so the quietness distance term needs a much wider
// fetch radius to find any track at all near a typical site — a tight buffer would leave most
// cells with no candidate and a flat, meaningless rail_score.
const RAIL_BUFFER_METRES = 500
const NOISE_SEED = 60
// Matches the reference solar-exposure code's np.random.seed(40) — kept distinct from NOISE_SEED
// so the two datasets' noise textures don't visually correlate cell-for-cell.
const SOLAR_NOISE_SEED = 40
// Matches the reference wind-exposure code's np.random.seed(30).
const WIND_NOISE_SEED = 30
// Matches the reference surface-temperature code's np.random.seed(10).
const TEMP_NOISE_SEED = 10
// Matches the reference night-experience code's np.random.seed(80) / seed(81) for its two
// independent noise terms (lighting, activity).
const LIGHTING_NOISE_SEED = 80
const ACTIVITY_NOISE_SEED = 81

export type AnalysisStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'too-large' | 'error'

export class AnalysisTooLargeError extends Error {}

export interface OpennessCell {
  type: 'Feature'
  properties: {
    urbanDensity: number
    openness: number
    solar: number
    wind: number
    temperature: number
    night: number
  }
  geometry: { type: 'Polygon'; coordinates: number[][][] }
}

export interface SiteOpennessAnalysis {
  type: 'FeatureCollection'
  features: OpennessCell[]
  cellSizeMetres: number
  buildingCount: number
}

export interface AttractorPoint {
  lon: number
  lat: number
  openness: number
}

// Five independent data layers (openness, solar, wind, temperature, night), each rendered through
// the same four views. A mode name is "<dataset><View>" (bare dataset name = the grid view) so the
// rest of the app can stay dataset-agnostic by deriving the pair via analysisDataset()/
// analysisView() below.
export type AnalysisMode =
  | 'off'
  | 'openness'
  | 'attractors'
  | 'intensity'
  | 'boundaries'
  | 'solar'
  | 'solarAttractors'
  | 'solarIntensity'
  | 'solarBoundaries'
  | 'wind'
  | 'windAttractors'
  | 'windIntensity'
  | 'windBoundaries'
  | 'temperature'
  | 'temperatureAttractors'
  | 'temperatureIntensity'
  | 'temperatureBoundaries'
  | 'night'
  | 'nightAttractors'
  | 'nightIntensity'
  | 'nightBoundaries'

export type AnalysisDataset = 'openness' | 'solar' | 'wind' | 'temperature' | 'night'
export type AnalysisView = 'grid' | 'attractors' | 'intensity' | 'boundaries'

export function analysisDataset(mode: AnalysisMode): AnalysisDataset {
  if (mode.startsWith('solar')) return 'solar'
  if (mode.startsWith('wind')) return 'wind'
  if (mode.startsWith('temperature')) return 'temperature'
  if (mode.startsWith('night')) return 'night'
  return 'openness'
}

export function analysisView(mode: AnalysisMode): AnalysisView | null {
  switch (mode) {
    case 'openness':
    case 'solar':
    case 'wind':
    case 'temperature':
    case 'night':
      return 'grid'
    case 'attractors':
    case 'solarAttractors':
    case 'windAttractors':
    case 'temperatureAttractors':
    case 'nightAttractors':
      return 'attractors'
    case 'intensity':
    case 'solarIntensity':
    case 'windIntensity':
    case 'temperatureIntensity':
    case 'nightIntensity':
      return 'intensity'
    case 'boundaries':
    case 'solarBoundaries':
    case 'windBoundaries':
    case 'temperatureBoundaries':
    case 'nightBoundaries':
      return 'boundaries'
    default:
      return null
  }
}

export function cellValue(cell: OpennessCell, dataset: AnalysisDataset): number {
  if (dataset === 'solar') return cell.properties.solar
  if (dataset === 'wind') return cell.properties.wind
  if (dataset === 'temperature') return cell.properties.temperature
  if (dataset === 'night') return cell.properties.night
  return cell.properties.openness
}

interface BuildingFootprint {
  centroidLon: number
  centroidLat: number
  areaM2: number
}

function makeProjector(refLat: number) {
  const refLatRad = (refLat * Math.PI) / 180
  const metresPerDegLon = 111320 * Math.cos(refLatRad)
  const metresPerDegLat = 110540
  return {
    toMetres: (lon: number, lat: number): [number, number] => [lon * metresPerDegLon, lat * metresPerDegLat],
    toLonLat: (x: number, y: number): [number, number] => [x / metresPerDegLon, y / metresPerDegLat],
    metresPerDegLon,
    metresPerDegLat,
  }
}

function ringAreaMetres(ring: number[][], projector: ReturnType<typeof makeProjector>): number {
  if (ring.length < 3) return 0
  const projected = ring.map(([lon, lat]) => projector.toMetres(lon, lat))
  let sum = 0
  for (let i = 0; i < projected.length - 1; i += 1) {
    const [x1, y1] = projected[i]
    const [x2, y2] = projected[i + 1]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum / 2)
}

// Even-odd ray casting; runs directly on lon/lat since containment is projection-invariant.
function pointInRings(lon: number, lat: number, rings: number[][][]): boolean {
  return rings.some((ring) => {
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
      if (intersect) inside = !inside
    }
    return inside
  })
}

// Testing corners as well as the centre catches thin/linear sites (e.g. rail or canal-side
// parcels) where a cell's exact centre can fall just outside the polygon despite the cell
// clearly overlapping it.
function cellIntersectsRings(x0: number, y0: number, x1: number, y1: number, rings: number[][][], projector: ReturnType<typeof makeProjector>): boolean {
  const samples: [number, number][] = [
    [(x0 + x1) / 2, (y0 + y1) / 2],
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]
  return samples.some(([sx, sy]) => {
    const [lon, lat] = projector.toLonLat(sx, sy)
    return pointInRings(lon, lat, rings)
  })
}

function seededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function hexStopsToRgb(hexStops: string[]): [number, number, number][] {
  return hexStops.map((hex) => {
    const n = parseInt(hex.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as [number, number, number]
  })
}

function rampColor(stops: [number, number, number][], t: number): string {
  const clamped = Math.max(0, Math.min(1, t))
  const scaled = clamped * (stops.length - 1)
  const index = Math.min(stops.length - 2, Math.floor(scaled))
  const localT = scaled - index
  const [r1, g1, b1] = stops[index]
  const [r2, g2, b2] = stops[index + 1]
  const r = Math.round(r1 + (r2 - r1) * localT)
  const g = Math.round(g1 + (g2 - g1) * localT)
  const b = Math.round(b1 + (b2 - b1) * localT)
  return `rgb(${r}, ${g}, ${b})`
}

// Blue-only ramp (no white) — white is reserved for cells at/above the whiteThreshold, so the
// bulk of the site reads as a dark-to-light blue gradient and white stands out as "the top slice".
const BLUE_RAMP_STOPS = hexStopsToRgb(['#081018', '#00638d', '#00ddff'])

export function opennessColor(value: number, whiteThreshold = 1): string {
  const clamped = Math.max(0, Math.min(1, value))
  if (whiteThreshold <= 0 || clamped >= whiteThreshold) return '#ffffff'
  return rampColor(BLUE_RAMP_STOPS, clamped / whiteThreshold)
}

// Dark-brown-to-bright-orange ramp for the solar exposure grid view — same white-top-slice
// treatment as opennessColor, just orange instead of blue so the two datasets read distinctly.
const ORANGE_RAMP_STOPS = hexStopsToRgb(['#1a0f00', '#b35900', '#ff9900'])

export function solarColor(value: number, whiteThreshold = 1): string {
  const clamped = Math.max(0, Math.min(1, value))
  if (whiteThreshold <= 0 || clamped >= whiteThreshold) return '#ffffff'
  return rampColor(ORANGE_RAMP_STOPS, clamped / whiteThreshold)
}

// Dark-teal-to-bright-mint ramp for the wind exposure grid view — a third, distinct hue alongside
// opennessColor's blue and solarColor's orange.
const TEAL_RAMP_STOPS = hexStopsToRgb(['#04120f', '#0d8a72', '#5cf2c4'])

export function windColor(value: number, whiteThreshold = 1): string {
  const clamped = Math.max(0, Math.min(1, value))
  if (whiteThreshold <= 0 || clamped >= whiteThreshold) return '#ffffff'
  return rampColor(TEAL_RAMP_STOPS, clamped / whiteThreshold)
}

// Dark-maroon-to-bright-red ramp for the surface temperature grid view — a fourth, distinct hue
// (heat-coded red, deliberately different from solarColor's orange-brown).
const RED_RAMP_STOPS = hexStopsToRgb(['#1a0000', '#990000', '#ff3333'])

export function temperatureColor(value: number, whiteThreshold = 1): string {
  const clamped = Math.max(0, Math.min(1, value))
  if (whiteThreshold <= 0 || clamped >= whiteThreshold) return '#ffffff'
  return rampColor(RED_RAMP_STOPS, clamped / whiteThreshold)
}

// Dark-magenta-to-bright-pink ramp for the night experience grid view — a fifth, distinct hue.
const PINK_RAMP_STOPS = hexStopsToRgb(['#1a0012', '#a3005c', '#ff5cb3'])

export function nightColor(value: number, whiteThreshold = 1): string {
  const clamped = Math.max(0, Math.min(1, value))
  if (whiteThreshold <= 0 || clamped >= whiteThreshold) return '#ffffff'
  return rampColor(PINK_RAMP_STOPS, clamped / whiteThreshold)
}

// The min value among a site's top TOP_OPENNESS_PERCENT cells (for whichever dataset is active) —
// used as the white cutoff so only that top slice renders white, regardless of how the rest of the
// site's values are spread.
export function getWhiteThreshold(
  analysis: SiteOpennessAnalysis,
  dataset: AnalysisDataset = 'openness',
  percent = TOP_OPENNESS_PERCENT
): number {
  if (analysis.features.length === 0) return 1
  const sorted = analysis.features.map((f) => cellValue(f, dataset)).sort((a, b) => b - a)
  const topCount = getTopCellCount(sorted.length, percent)
  return sorted[topCount - 1]
}

export function getTopCellCount(totalCells: number, percent = TOP_OPENNESS_PERCENT): number {
  return Math.max(1, Math.round(totalCells * percent))
}

// Grayscale ramp for the "attractors" view: only cells above HIGH_OPENNESS_THRESHOLD are shown,
// so that range is stretched across the full black-to-white span for visible contrast.
export function monochromeColor(value: number, min = HIGH_OPENNESS_THRESHOLD, max = 1): string {
  const t = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 1
  const gray = Math.round(t * 255)
  return `rgb(${gray}, ${gray}, ${gray})`
}

// "Intensity field" view: cells at/above INTENSITY_THRESHOLD are drawn as circles rather than
// squares — a dark blue-grey at the threshold brightening to cyan at 1, so intensity reads through
// both color and size (paired with circleRadiusMetres below).
export function circleColor(value: number): string {
  const clamped = Math.max(0, Math.min(1, value))
  const r = Math.round((0.35 + clamped * 0.25) * 255)
  const g = Math.round((0.35 + clamped * 0.55) * 255)
  const b = Math.round((0.35 + clamped * 0.65) * 255)
  return `rgb(${r}, ${g}, ${b})`
}

export function circleRadiusMetres(value: number, cellSizeMetres = GRID_CELL_METRES): number {
  const clamped = Math.max(0, Math.min(1, value))
  return cellSizeMetres * (0.15 + clamped * 0.25)
}

// Radius (in metres) used only for the union/merge geometry beneath the "boundaries" view — a
// tighter footprint than the visible circleRadiusMetres above, matching the reference's separate
// "CREATE CIRCLE GEOMETRIES" radius (used purely for shape-merging, never drawn on its own).
function unionRadiusMetres(value: number, cellSizeMetres = GRID_CELL_METRES): number {
  const clamped = Math.max(0, Math.min(1, value))
  return cellSizeMetres * (0.1 + clamped * 0.15)
}

// Dilate, dilate again, then erode back ("closing") — rounds off the jagged edges left by
// unioning many small circles, turning them into one or more smooth "organic" outlines. Mirrors
// the reference's merged.buffer(6).buffer(8).buffer(-8).
function smoothOrganicShape(shape: Feature<Polygon | MultiPolygon>): Feature<Polygon | MultiPolygon> | null {
  const step1 = turf.buffer(shape, 6, { units: 'meters' })
  if (!step1) return null
  const step2 = turf.buffer(step1, 8, { units: 'meters' })
  if (!step2) return null
  return turf.buffer(step2, -8, { units: 'meters' }) ?? null
}

// Builds a single continuous "organic" outline around the site's high-intensity cells: each
// qualifying cell is buffered into a small circle, all circles are unioned into one shape, then
// smoothed — turning a scattered grid of hotspots into one or more flowing boundary lines.
export function computeOrganicBoundary(
  analysis: SiteOpennessAnalysis,
  dataset: AnalysisDataset = 'openness',
  threshold = INTENSITY_THRESHOLD
): Feature<Polygon | MultiPolygon> | null {
  const highCells = analysis.features.filter((f) => cellValue(f, dataset) >= threshold)
  if (highCells.length === 0) return null

  const circles = highCells.map((cell) => {
    const [lon, lat] = cellCenter(cell)
    return turf.circle([lon, lat], unionRadiusMetres(cellValue(cell, dataset)), { steps: 24, units: 'meters' })
  })

  const merged = circles.length === 1 ? circles[0] : turf.union(turf.featureCollection(circles))
  if (!merged) return null

  return smoothOrganicShape(merged as Feature<Polygon | MultiPolygon>)
}

async function fetchBuildingFootprints(
  bbox: [number, number, number, number],
  projector: ReturnType<typeof makeProjector>
): Promise<BuildingFootprint[]> {
  const [south, west, north, east] = bbox
  const query = `[out:json][timeout:25];way["building"](${south},${west},${north},${east});out geom;`

  const response = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
  })
  if (!response.ok) throw new Error('Overpass request failed')

  const json = (await response.json()) as { elements?: Array<{ type: string; geometry?: Array<{ lat: number; lon: number }> }> }
  const footprints: BuildingFootprint[] = []

  for (const el of json.elements ?? []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 3) continue
    const ring = el.geometry.map((pt) => [pt.lon, pt.lat])
    let sumLon = 0
    let sumLat = 0
    for (const [lon, lat] of ring) {
      sumLon += lon
      sumLat += lat
    }
    footprints.push({
      centroidLon: sumLon / ring.length,
      centroidLat: sumLat / ring.length,
      areaM2: ringAreaMetres(ring, projector),
    })
  }

  return footprints
}

// Railway centerlines (lon/lat point pairs, one per segment) for the night-experience quietness
// term below — fetched as plain line segments rather than footprints since a rail line isn't
// meaningfully reducible to a single centroid the way a building is.
async function fetchRailwaySegments(bbox: [number, number, number, number]): Promise<Array<[[number, number], [number, number]]>> {
  const [south, west, north, east] = bbox
  const query = `[out:json][timeout:25];way["railway"](${south},${west},${north},${east});out geom;`

  const response = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
  })
  if (!response.ok) throw new Error('Overpass request failed')

  const json = (await response.json()) as { elements?: Array<{ type: string; geometry?: Array<{ lat: number; lon: number }> }> }
  const segments: Array<[[number, number], [number, number]]> = []

  for (const el of json.elements ?? []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue
    for (let i = 0; i < el.geometry.length - 1; i += 1) {
      segments.push([
        [el.geometry[i].lon, el.geometry[i].lat],
        [el.geometry[i + 1].lon, el.geometry[i + 1].lat],
      ])
    }
  }

  return segments
}

function pointToSegmentDistanceMetres(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSq = dx * dx + dy * dy
  let t = lengthSq === 0 ? 0 : ((px - a[0]) * dx + (py - a[1]) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  const closestX = a[0] + t * dx
  const closestY = a[1] + t * dy
  const distX = px - closestX
  const distY = py - closestY
  return Math.sqrt(distX * distX + distY * distY)
}

// Divides the selected site into a 20m grid and scores each cell for "visual openness":
// mostly a function of nearby building density (fetched live from OSM), with a seeded noise
// term for texture — mirrors the weighting used in the original offline Python analysis. Also
// computes the solar and wind exposure layers in the same pass, reusing this one building fetch
// (solar) and the already-loaded Thames line (wind) rather than issuing extra requests per mode.
export async function analyzeVisualOpenness(
  feature: BrownfieldFeature,
  thames: ThamesLine | null
): Promise<SiteOpennessAnalysis | null> {
  const rings = getExteriorRings(feature.geometry)
  if (rings.length === 0) return null

  const allPoints = rings.flat()
  const lons = allPoints.map((p) => p[0])
  const lats = allPoints.map((p) => p[1])
  const minLon = Math.min(...lons)
  const maxLon = Math.max(...lons)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const refLat = (minLat + maxLat) / 2
  const projector = makeProjector(refLat)

  const [minX, minY] = projector.toMetres(minLon, minLat)
  const [maxX, maxY] = projector.toMetres(maxLon, maxLat)
  const cols = Math.max(1, Math.ceil((maxX - minX) / GRID_CELL_METRES))
  const rows = Math.max(1, Math.ceil((maxY - minY) / GRID_CELL_METRES))
  if (cols * rows > MAX_CANDIDATE_CELLS) {
    throw new AnalysisTooLargeError('Site is too large for a live 20m grid analysis.')
  }

  const bufferLon = BUILDING_BUFFER_METRES / projector.metresPerDegLon
  const bufferLat = BUILDING_BUFFER_METRES / projector.metresPerDegLat
  const railBufferLon = RAIL_BUFFER_METRES / projector.metresPerDegLon
  const railBufferLat = RAIL_BUFFER_METRES / projector.metresPerDegLat

  let buildings: BuildingFootprint[]
  let railways: Array<[[number, number], [number, number]]>
  try {
    const [buildingsResult, railwaysResult] = await Promise.all([
      fetchBuildingFootprints(
        [minLat - bufferLat, minLon - bufferLon, maxLat + bufferLat, maxLon + bufferLon],
        projector
      ),
      // Non-fatal: railways only feed the night-experience quietness term, so a failed fetch
      // just falls back to "no railway found nearby" rather than failing the whole analysis.
      fetchRailwaySegments([
        minLat - railBufferLat,
        minLon - railBufferLon,
        maxLat + railBufferLat,
        maxLon + railBufferLon,
      ]).catch(() => [] as Array<[[number, number], [number, number]]>),
    ])
    buildings = buildingsResult
    railways = railwaysResult
  } catch {
    return null
  }

  const buildingAreaByCell = new Map<string, number>()
  for (const building of buildings) {
    const [x, y] = projector.toMetres(building.centroidLon, building.centroidLat)
    const col = Math.floor((x - minX) / GRID_CELL_METRES)
    const row = Math.floor((y - minY) / GRID_CELL_METRES)
    if (col < 0 || col >= cols || row < 0 || row >= rows) continue
    const key = `${col}:${row}`
    buildingAreaByCell.set(key, (buildingAreaByCell.get(key) ?? 0) + building.areaM2)
  }

  // Building centroids in metres, for the solar-exposure distance term below — a point-to-nearest-
  // centroid distance approximates the reference's grid.centroid.distance(building_union).
  const buildingPointsMetres = buildings.map((b) => projector.toMetres(b.centroidLon, b.centroidLat))

  function nearestBuildingDistanceMetres(x: number, y: number): number {
    let min = Infinity
    for (const [bx, by] of buildingPointsMetres) {
      const dx = bx - x
      const dy = by - y
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d < min) min = d
    }
    return Number.isFinite(min) ? min : 0
  }

  // Railway segments in metres, for the night-experience quietness term below.
  const railSegmentsMetres = railways.map(
    ([a, b]) => [projector.toMetres(a[0], a[1]), projector.toMetres(b[0], b[1])] as [[number, number], [number, number]]
  )

  function nearestRailwayDistanceMetres(x: number, y: number): number {
    if (railSegmentsMetres.length === 0) return 0
    let min = Infinity
    for (const [a, b] of railSegmentsMetres) {
      const d = pointToSegmentDistanceMetres(x, y, a, b)
      if (d < min) min = d
    }
    return Number.isFinite(min) ? min : 0
  }

  const cellArea = GRID_CELL_METRES * GRID_CELL_METRES
  const random = seededRandom(NOISE_SEED)
  const solarRandom = seededRandom(SOLAR_NOISE_SEED)
  const windRandom = seededRandom(WIND_NOISE_SEED)
  const tempRandom = seededRandom(TEMP_NOISE_SEED)
  const lightingRandom = seededRandom(LIGHTING_NOISE_SEED)
  const activityRandom = seededRandom(ACTIVITY_NOISE_SEED)
  const cellMeta: Array<{
    col: number
    row: number
    urbanDensity: number
    buildingDist: number
    waterDist: number
    railDist: number
  }> = []
  const rawValues: number[] = []

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x0 = minX + col * GRID_CELL_METRES
      const y0 = minY + row * GRID_CELL_METRES
      const x1 = x0 + GRID_CELL_METRES
      const y1 = y0 + GRID_CELL_METRES
      if (!cellIntersectsRings(x0, y0, x1, y1, rings, projector)) continue

      const cx = (x0 + x1) / 2
      const cy = (y0 + y1) / 2
      const urbanDensity = Math.min(1, (buildingAreaByCell.get(`${col}:${row}`) ?? 0) / cellArea)
      const buildingDist = nearestBuildingDistanceMetres(cx, cy)
      const [cellLon, cellLat] = projector.toLonLat(cx, cy)
      const waterDist = thames ? distanceToThamesMetres([cellLon, cellLat], thames) : 0
      const railDist = nearestRailwayDistanceMetres(cx, cy)
      cellMeta.push({ col, row, urbanDensity, buildingDist, waterDist, railDist })
      rawValues.push(0.7 * (1 - urbanDensity) + 0.3 * random())
    }
  }

  if (rawValues.length === 0) return null

  const minRaw = Math.min(...rawValues)
  const maxRaw = Math.max(...rawValues)
  const range = maxRaw - minRaw

  // Shared building-distance normalization — feeds both the solar and temperature formulas below,
  // since both derive from the same underlying "distance to nearest building" (the reference's
  // grid.centroid.distance(building_union)), just combined differently:
  //   urban_density = 1 - normalize(building_dist)  ->  distNorm below is 1 - urban_density
  const dists = cellMeta.map((m) => m.buildingDist)
  const minDist = Math.min(...dists)
  const maxDist = Math.max(...dists)
  const distRange = maxDist - minDist
  const distNorms = cellMeta.map((meta) => (distRange > 0 ? (meta.buildingDist - minDist) / distRange : 0.5))

  // Reference formula: RESULT = normalize(0.6 * (1 - urban_density) + 0.4 * solar_noise) — since
  // (1 - urban_density) reduces to normalize(building_dist) (i.e. distNorm), that's what's
  // combined with noise below, then the combined value is normalized a second time.
  const rawSolarValues = distNorms.map((distNorm) => 0.6 * distNorm + 0.4 * solarRandom())

  const minSolarRaw = Math.min(...rawSolarValues)
  const maxSolarRaw = Math.max(...rawSolarValues)
  const solarRange = maxSolarRaw - minSolarRaw

  // Reference formula: base_temp = uniform(0.4, 1), RESULT = normalize(0.7 * urban_density +
  // 0.3 * base_temp) — urban_density is used directly here (not inverted like solar above), so
  // cells closer to buildings read hotter (urban heat-island effect).
  const rawTempValues = distNorms.map((distNorm) => {
    const urbanDensity = 1 - distNorm
    const baseTemp = 0.4 + 0.6 * tempRandom()
    return 0.7 * urbanDensity + 0.3 * baseTemp
  })

  const minTempRaw = Math.min(...rawTempValues)
  const maxTempRaw = Math.max(...rawTempValues)
  const tempRange = maxTempRaw - minTempRaw

  // Reference formula: water_cooling = 1 - normalize(water_dist) — closer to water raises the
  // value. Computed once and reused below both by wind exposure and by night's water_atmosphere
  // term (the reference's water_atmosphere = grid["water_cooling"] directly).
  const waterDists = cellMeta.map((m) => m.waterDist)
  const minWaterDist = Math.min(...waterDists)
  const maxWaterDist = Math.max(...waterDists)
  const waterDistRange = maxWaterDist - minWaterDist
  const waterCoolings = waterDists.map((waterDist) =>
    waterDistRange > 0 ? 1 - (waterDist - minWaterDist) / waterDistRange : 0.5
  )

  // RESULT = normalize(0.6 * water_cooling + 0.4 * wind_noise)
  const rawWindValues = waterCoolings.map((waterCooling) => 0.6 * waterCooling + 0.4 * windRandom())

  const minWindRaw = Math.min(...rawWindValues)
  const maxWindRaw = Math.max(...rawWindValues)
  const windRange = maxWindRaw - minWindRaw

  // Reference formula: rail_score = normalize(rail_dist) (farther from rail = quieter);
  // quietness = normalize(0.6 * rail_score + 0.4 * (1 - urban_density)) — the second term reduces
  // to distNorm (already computed above for solar/temperature), same reasoning as there.
  const railDists = cellMeta.map((m) => m.railDist)
  const minRailDist = Math.min(...railDists)
  const maxRailDist = Math.max(...railDists)
  const railDistRange = maxRailDist - minRailDist
  const railScores = railDists.map((railDist) => (railDistRange > 0 ? (railDist - minRailDist) / railDistRange : 0.5))

  const rawQuietnessValues = railScores.map((railScore, i) => 0.6 * railScore + 0.4 * distNorms[i])
  const minQuietRaw = Math.min(...rawQuietnessValues)
  const maxQuietRaw = Math.max(...rawQuietnessValues)
  const quietRange = maxQuietRaw - minQuietRaw
  const quietness = rawQuietnessValues.map((v) => (quietRange > 0 ? (v - minQuietRaw) / quietRange : 0.5))

  // Reference formula: RESULT = normalize(0.40 * lighting + 0.30 * activity +
  // 0.20 * water_atmosphere + 0.10 * quietness) — lighting/activity are used as raw per-cell
  // noise samples (no intermediate normalize), unlike every other term feeding this formula.
  const rawNightValues = waterCoolings.map(
    (waterAtmosphere, i) => 0.4 * lightingRandom() + 0.3 * activityRandom() + 0.2 * waterAtmosphere + 0.1 * quietness[i]
  )

  const minNightRaw = Math.min(...rawNightValues)
  const maxNightRaw = Math.max(...rawNightValues)
  const nightRange = maxNightRaw - minNightRaw

  const cells: OpennessCell[] = cellMeta.map((meta, i) => {
    const openness = range > 0 ? (rawValues[i] - minRaw) / range : 0.5
    const solar = solarRange > 0 ? (rawSolarValues[i] - minSolarRaw) / solarRange : 0.5
    const wind = windRange > 0 ? (rawWindValues[i] - minWindRaw) / windRange : 0.5
    const temperature = tempRange > 0 ? (rawTempValues[i] - minTempRaw) / tempRange : 0.5
    const night = nightRange > 0 ? (rawNightValues[i] - minNightRaw) / nightRange : 0.5
    const x0 = minX + meta.col * GRID_CELL_METRES
    const y0 = minY + meta.row * GRID_CELL_METRES
    const x1 = x0 + GRID_CELL_METRES
    const y1 = y0 + GRID_CELL_METRES
    const corners = [
      projector.toLonLat(x0, y0),
      projector.toLonLat(x1, y0),
      projector.toLonLat(x1, y1),
      projector.toLonLat(x0, y1),
      projector.toLonLat(x0, y0),
    ]
    return {
      type: 'Feature' as const,
      properties: { urbanDensity: meta.urbanDensity, openness, solar, wind, temperature, night },
      geometry: { type: 'Polygon' as const, coordinates: [corners] },
    }
  })

  return {
    type: 'FeatureCollection',
    features: cells,
    cellSizeMetres: GRID_CELL_METRES,
    buildingCount: buildings.length,
  }
}

export function cellCenter(cell: OpennessCell): [number, number] {
  const ring = cell.geometry.coordinates[0]
  const lons = ring.slice(0, 4).map((p) => p[0])
  const lats = ring.slice(0, 4).map((p) => p[1])
  return [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]
}

function approxDistanceMetres(a: [number, number], b: [number, number]): number {
  const refLatRad = (((a[1] + b[1]) / 2) * Math.PI) / 180
  const dx = (b[0] - a[0]) * 111320 * Math.cos(refLatRad)
  const dy = (b[1] - a[1]) * 110540
  return Math.sqrt(dx * dx + dy * dy)
}

// Greedily picks the highest-openness cells that are at least ATTRACTOR_MIN_DIST_METRES apart,
// so the result reads as distinct hotspots rather than a cluster of adjacent cells. Defaults to
// the top 5% of the site's cells rather than a fixed number, so larger sites surface more points.
export function getTopAttractors(
  analysis: SiteOpennessAnalysis,
  dataset: AnalysisDataset = 'openness',
  count?: number
): AttractorPoint[] {
  const targetCount = count ?? getTopCellCount(analysis.features.length)
  const sorted = [...analysis.features].sort((a, b) => cellValue(b, dataset) - cellValue(a, dataset))
  const attractors: AttractorPoint[] = []

  for (const cell of sorted) {
    const [lon, lat] = cellCenter(cell)
    const tooClose = attractors.some(
      (a) => approxDistanceMetres([a.lon, a.lat], [lon, lat]) < ATTRACTOR_MIN_DIST_METRES
    )
    if (tooClose) continue
    attractors.push({ lon, lat, openness: cellValue(cell, dataset) })
    if (attractors.length >= targetCount) break
  }

  return attractors
}
