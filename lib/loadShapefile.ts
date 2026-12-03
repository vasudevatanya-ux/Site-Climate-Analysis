import shp from 'shpjs'
import type { FeatureCollection } from 'geojson'
import type { BrownfieldCollection, BrownfieldFeature } from './types'

const GEOJSON_PATH = '/data/brownfields.geojson'
const ZIP_PATH = '/data/brownfields.zip'
const SHP_BASE_PATH = '/data/brownfields'

function toFeatures(result: FeatureCollection | FeatureCollection[]): BrownfieldFeature[] {
  const collections = Array.isArray(result) ? result : [result]
  const features: BrownfieldFeature[] = []
  let index = 0

  for (const collection of collections) {
    for (const feature of collection.features) {
      if (!feature.geometry) continue
      features.push({
        type: 'Feature',
        id: String(feature.id ?? index),
        geometry: feature.geometry,
        properties: (feature.properties ?? {}) as BrownfieldFeature['properties'],
      })
      index += 1
    }
  }

  return features
}

async function loadFromGeoJson(): Promise<BrownfieldCollection | null> {
  let response: Response
  try {
    response = await fetch(GEOJSON_PATH, { cache: 'force-cache' })
  } catch {
    return null
  }
  if (!response.ok) return null

  const result = (await response.json()) as FeatureCollection
  const features = toFeatures(result)
  if (features.length === 0) {
    throw new Error('The GeoJSON file loaded but contained no sites.')
  }

  return { type: 'FeatureCollection', features }
}

async function loadFromShapefile(): Promise<BrownfieldCollection> {
  let source = ZIP_PATH
  try {
    const zipResponse = await fetch(ZIP_PATH, { method: 'HEAD', cache: 'no-store' })
    if (!zipResponse.ok) source = SHP_BASE_PATH
  } catch {
    source = SHP_BASE_PATH
  }

  let result: FeatureCollection | FeatureCollection[]
  try {
    result = await shp(source)
  } catch {
    throw new Error(
      'Could not load brownfield site data. Add brownfields.geojson, brownfields.zip, or brownfields.shp/.dbf/.shx/.prj to public/data — see public/data/README.md.'
    )
  }

  const features = toFeatures(result)
  if (features.length === 0) {
    throw new Error('The shapefile loaded but contained no sites.')
  }

  return { type: 'FeatureCollection', features }
}

export async function loadShapefileData(): Promise<BrownfieldCollection> {
  const geoJsonResult = await loadFromGeoJson()
  if (geoJsonResult) return geoJsonResult

  return loadFromShapefile()
}
