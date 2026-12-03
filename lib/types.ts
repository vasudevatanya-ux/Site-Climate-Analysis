import type { Feature, FeatureCollection, Geometry } from 'geojson'

export type BrownfieldSiteProperties = Record<string, string | number | boolean | null>

export interface BrownfieldFeature extends Feature<Geometry, BrownfieldSiteProperties> {
  id: string
}

export interface BrownfieldCollection extends FeatureCollection<Geometry, BrownfieldSiteProperties> {
  features: BrownfieldFeature[]
}

const NAME_KEYS = ['sitenameaddress', 'sitename', 'name', 'address', 'title', 'sitenam']
const REFERENCE_KEYS = ['sitereference', 'reference', 'siteref', 'ref', 'objectid', 'fid']
const AREA_KEYS = ['sitearea', 'hectares', 'areaha', 'areahectares']
const STATUS_KEYS = ['planningpermissionstatus', 'planningstatus', 'status']
const OWNERSHIP_KEYS = ['ownershipstatus', 'ownership']

function findProperty(properties: BrownfieldSiteProperties, keys: string[]): string | number | boolean | null {
  const normalizedEntries = Object.entries(properties).map(
    ([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ''), value] as const
  )
  for (const key of keys) {
    const match = normalizedEntries.find(([normalizedKey]) => normalizedKey === key)
    if (match && match[1] !== null && match[1] !== '') return match[1]
  }
  return null
}

export function getSiteName(feature: BrownfieldFeature): string {
  const value = findProperty(feature.properties, NAME_KEYS)
  return value !== null ? String(value) : `Site ${feature.id}`
}

export function getSiteReference(feature: BrownfieldFeature): string | null {
  const value = findProperty(feature.properties, REFERENCE_KEYS)
  return value !== null ? String(value) : null
}

export function getSiteStatus(feature: BrownfieldFeature): string | null {
  const value = findProperty(feature.properties, STATUS_KEYS)
  return value !== null ? String(value) : null
}

export function getSiteOwnership(feature: BrownfieldFeature): string | null {
  const value = findProperty(feature.properties, OWNERSHIP_KEYS)
  return value !== null ? String(value) : null
}

export function getExteriorRings(geometry: Geometry): number[][][] {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates[0] as number[][]]
  }
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as number[][][][]).map((polygon) => polygon[0])
  }
  return []
}

export function getFeatureCentroid(feature: BrownfieldFeature): [number, number] {
  if (feature.geometry.type === 'Point') {
    return feature.geometry.coordinates as [number, number]
  }

  const rings = getExteriorRings(feature.geometry)
  let sumLon = 0
  let sumLat = 0
  let count = 0
  for (const ring of rings) {
    for (const [lon, lat] of ring) {
      sumLon += lon
      sumLat += lat
      count += 1
    }
  }

  if (count === 0) return [0, 0]
  return [sumLon / count, sumLat / count]
}

// Ring coordinates are projected to an equirectangular metre grid (good enough at London's
// latitude and site scale) so area can be derived without a geometry library dependency.
function ringAreaSquareMetres(ring: number[][]): number {
  if (ring.length < 3) return 0
  const originLatRad = (ring[0][1] * Math.PI) / 180
  const metresPerDegLon = 111320 * Math.cos(originLatRad)
  const metresPerDegLat = 110540
  const projected = ring.map(([lon, lat]) => [lon * metresPerDegLon, lat * metresPerDegLat])
  let sum = 0
  for (let i = 0; i < projected.length - 1; i += 1) {
    const [x1, y1] = projected[i]
    const [x2, y2] = projected[i + 1]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum / 2)
}

function polygonAreaSquareMetres(coordinates: number[][][]): number {
  if (!coordinates.length) return 0
  const outer = ringAreaSquareMetres(coordinates[0])
  const holes = coordinates.slice(1).reduce((sum, ring) => sum + ringAreaSquareMetres(ring), 0)
  return Math.max(outer - holes, 0)
}

function computeGeometryAreaHectares(geometry: Geometry): number | null {
  if (geometry.type === 'Polygon') {
    return polygonAreaSquareMetres(geometry.coordinates as number[][][]) / 10000
  }
  if (geometry.type === 'MultiPolygon') {
    const total = (geometry.coordinates as number[][][][]).reduce(
      (sum, polygon) => sum + polygonAreaSquareMetres(polygon),
      0
    )
    return total / 10000
  }
  return null
}

export function getSiteAreaHectares(feature: BrownfieldFeature): number | null {
  const raw = findProperty(feature.properties, AREA_KEYS)
  if (raw !== null) {
    const numeric = Number(raw)
    if (!Number.isNaN(numeric) && numeric > 0) return numeric
  }
  return computeGeometryAreaHectares(feature.geometry)
}
