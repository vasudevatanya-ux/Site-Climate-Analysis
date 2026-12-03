declare module 'shpjs' {
  import type { FeatureCollection } from 'geojson'

  export default function shp(source: string | ArrayBuffer): Promise<FeatureCollection | FeatureCollection[]>
}
