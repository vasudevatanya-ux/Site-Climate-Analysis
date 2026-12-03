export interface ThamesLine {
  type: 'Feature'
  properties: Record<string, unknown>
  geometry: { type: 'MultiLineString'; coordinates: number[][][] }
}

export const THAMES_BUFFER_METRES = 1000

// A single fixed reference latitude (rather than a per-point one) keeps the projection
// consistent when comparing distances between a site and a river segment at a different latitude.
const REFERENCE_LAT_RAD = (51.5 * Math.PI) / 180
const METRES_PER_DEG_LON = 111320 * Math.cos(REFERENCE_LAT_RAD)
const METRES_PER_DEG_LAT = 110540

function project(point: number[]): [number, number] {
  return [point[0] * METRES_PER_DEG_LON, point[1] * METRES_PER_DEG_LAT]
}

function pointToSegmentDistance(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSq = dx * dx + dy * dy
  let t = lengthSq === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  const closestX = a[0] + t * dx
  const closestY = a[1] + t * dy
  const distX = p[0] - closestX
  const distY = p[1] - closestY
  return Math.sqrt(distX * distX + distY * distY)
}

export async function loadThamesLine(): Promise<ThamesLine | null> {
  try {
    const response = await fetch('/data/thames.geojson')
    if (!response.ok) return null
    return (await response.json()) as ThamesLine
  } catch {
    return null
  }
}

export function distanceToThamesMetres(point: [number, number], thames: ThamesLine): number {
  const projectedPoint = project(point)
  let minDistance = Infinity

  for (const line of thames.geometry.coordinates) {
    for (let i = 0; i < line.length - 1; i += 1) {
      const a = project(line[i])
      const b = project(line[i + 1])
      const distance = pointToSegmentDistance(projectedPoint, a, b)
      if (distance < minDistance) minDistance = distance
    }
  }

  return minDistance
}
