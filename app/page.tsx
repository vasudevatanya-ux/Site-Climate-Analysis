'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Sidebar from '@/components/Sidebar'
import Loader from '@/components/Loader'
import Legend from '@/components/Legend'
import { loadShapefileData } from '@/lib/loadShapefile'
import { THAMES_BUFFER_METRES, distanceToThamesMetres, loadThamesLine, type ThamesLine } from '@/lib/thames'
import { getFeatureCentroid, type BrownfieldCollection } from '@/lib/types'
import {
  AnalysisTooLargeError,
  analysisDataset,
  analysisView,
  analyzeVisualOpenness,
  computeOrganicBoundary,
  getTopAttractors,
  type AnalysisMode,
  type AnalysisStatus,
  type SiteOpennessAnalysis,
} from '@/lib/analysis'

const MapView = dynamic(() => import('@/components/Map3D'), {
  ssr: false,
  loading: () => <Loader label="Loading map…" />,
})

export default function Page() {
  const [data, setData] = useState<BrownfieldCollection | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [thamesLine, setThamesLine] = useState<ThamesLine | null>(null)
  const [thamesReady, setThamesReady] = useState(false)
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null)
  const [darkMode, setDarkMode] = useState(false)
  const [nearThamesOnly, setNearThamesOnly] = useState(false)

  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('off')
  const [analysis, setAnalysis] = useState<SiteOpennessAnalysis | null>(null)
  const [analysisStatus, setAnalysisStatus] = useState<AnalysisStatus>('idle')
  const analysisCacheRef = useRef<Map<string, SiteOpennessAnalysis | null>>(new Map())

  useEffect(() => {
    let cancelled = false

    loadShapefileData()
      .then((collection) => {
        if (!cancelled) setData(collection)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load shapefile data.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    loadThamesLine()
      .then((line) => {
        if (!cancelled) setThamesLine(line)
      })
      .finally(() => {
        if (!cancelled) setThamesReady(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const withinThamesIds = useMemo(() => {
    if (!data || !thamesLine) return null
    const ids = new Set<string>()
    for (const feature of data.features) {
      const centroid = getFeatureCentroid(feature)
      if (distanceToThamesMetres(centroid, thamesLine) <= THAMES_BUFFER_METRES) {
        ids.add(feature.id)
      }
    }
    return ids
  }, [data, thamesLine])

  const visibleData = useMemo(() => {
    if (!data) return null
    if (!nearThamesOnly || !withinThamesIds) return data
    return { type: 'FeatureCollection' as const, features: data.features.filter((f) => withinThamesIds.has(f.id)) }
  }, [data, nearThamesOnly, withinThamesIds])

  useEffect(() => {
    if (!visibleData || !selectedSiteId) return
    const stillVisible = visibleData.features.some((f) => f.id === selectedSiteId)
    if (!stillVisible) setSelectedSiteId(null)
  }, [visibleData, selectedSiteId])

  // Selecting a site should only show its specs first — analysis is opt-in via the sidebar toggle.
  function handleSelectSite(id: string | null) {
    setSelectedSiteId(id)
    setAnalysisMode('off')
    setAnalysis(null)
    setAnalysisStatus('idle')
  }

  useEffect(() => {
    // Waits for the Thames line to finish loading (success or not) before running any analysis,
    // since the wind-exposure layer's water-distance term depends on it — starting earlier would
    // cache a stale "no water data" result for the site that never gets recomputed.
    if (analysisMode === 'off' || !selectedSiteId || !visibleData || !thamesReady) return

    const feature = visibleData.features.find((f) => f.id === selectedSiteId)
    if (!feature) return

    const cached = analysisCacheRef.current.get(selectedSiteId)
    if (cached !== undefined) {
      setAnalysis(cached)
      setAnalysisStatus(cached ? 'ready' : 'empty')
      return
    }

    let cancelled = false
    setAnalysisStatus('loading')

    analyzeVisualOpenness(feature, thamesLine)
      .then((result) => {
        if (cancelled) return
        analysisCacheRef.current.set(selectedSiteId, result)
        setAnalysis(result)
        setAnalysisStatus(result ? 'ready' : 'empty')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setAnalysisStatus(err instanceof AnalysisTooLargeError ? 'too-large' : 'error')
      })

    return () => {
      cancelled = true
    }
  }, [analysisMode, selectedSiteId, visibleData, thamesReady, thamesLine])

  const attractors = useMemo(() => {
    const view = analysisView(analysisMode)
    if (!view || view === 'grid' || !analysis) return []
    return getTopAttractors(analysis, analysisDataset(analysisMode), 6)
  }, [analysisMode, analysis])

  const boundary = useMemo(() => {
    if (analysisView(analysisMode) !== 'boundaries' || !analysis) return null
    return computeOrganicBoundary(analysis, analysisDataset(analysisMode))
  }, [analysisMode, analysis])

  return (
    <div className={darkMode ? 'dark' : ''}>
      <main className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-neutral-50 dark:bg-neutral-950 md:flex-row">
        <div className="h-[min(52dvh,520px)] w-full shrink-0 md:h-full md:w-[380px]">
          <Sidebar
            data={visibleData}
            selectedSiteId={selectedSiteId}
            onSelectSite={handleSelectSite}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((value) => !value)}
            nearThamesOnly={nearThamesOnly}
            onToggleNearThames={() => setNearThamesOnly((value) => !value)}
            thamesAvailable={thamesLine !== null}
            analysisMode={analysisMode}
            onSetAnalysisMode={setAnalysisMode}
            analysisStatus={analysisStatus}
            analysis={analysis}
            attractorCount={attractors.length}
          />
        </div>
        <div className="relative min-h-0 flex-1">
          {loading && <Loader />}
          {!loading && error && (
            <div className="flex h-full w-full items-center justify-center bg-neutral-50 px-8 text-center text-sm text-neutral-500 dark:bg-neutral-950 dark:text-neutral-400">
              {error}
            </div>
          )}
          {!loading && !error && visibleData && (
            <>
              <MapView
                data={visibleData}
                thamesLine={thamesLine}
                selectedSiteId={selectedSiteId}
                onSelectSite={handleSelectSite}
                darkMode={darkMode}
                analysisMode={analysisMode}
                analysis={analysis}
                attractors={attractors}
                boundary={boundary}
              />
              <Legend />
            </>
          )}
        </div>
      </main>
    </div>
  )
}
