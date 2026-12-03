'use client'

import { useMemo, useState } from 'react'
import type { BrownfieldCollection } from '@/lib/types'
import { getSiteAreaHectares, getSiteName, getSiteReference } from '@/lib/types'
import type { AnalysisMode, AnalysisStatus, SiteOpennessAnalysis } from '@/lib/analysis'
import { HIGH_OPENNESS_THRESHOLD, INTENSITY_THRESHOLD, analysisDataset, analysisView } from '@/lib/analysis'
import StatsCard from './StatsCard'
import SitePopup from './SitePopup'

interface SidebarProps {
  data: BrownfieldCollection | null
  selectedSiteId: string | null
  onSelectSite: (id: string | null) => void
  darkMode: boolean
  onToggleDarkMode: () => void
  nearThamesOnly: boolean
  onToggleNearThames: () => void
  thamesAvailable: boolean
  analysisMode: AnalysisMode
  onSetAnalysisMode: (mode: AnalysisMode) => void
  analysisStatus: AnalysisStatus
  analysis: SiteOpennessAnalysis | null
  attractorCount: number
}

export default function Sidebar({
  data,
  selectedSiteId,
  onSelectSite,
  darkMode,
  onToggleDarkMode,
  nearThamesOnly,
  onToggleNearThames,
  thamesAvailable,
  analysisMode,
  onSetAnalysisMode,
  analysisStatus,
  analysis,
  attractorCount,
}: SidebarProps) {
  const [query, setQuery] = useState('')

  const features = useMemo(() => data?.features ?? [], [data])

  const stats = useMemo(() => {
    const totalArea = features.reduce((sum, feature) => sum + (getSiteAreaHectares(feature) ?? 0), 0)
    return {
      count: features.length,
      totalAreaHectares: totalArea,
    }
  }, [features])

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return features
    return features.filter((feature) => {
      const name = getSiteName(feature).toLowerCase()
      const reference = (getSiteReference(feature) ?? '').toLowerCase()
      return name.includes(trimmed) || reference.includes(trimmed)
    })
  }, [features, query])

  const selectedFeature = features.find((feature) => feature.id === selectedSiteId) ?? null
  const view = analysisView(analysisMode)
  const dataset = analysisDataset(analysisMode)

  function modeButtonClass(active: boolean): string {
    return `rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
      active
        ? 'border-brownfield bg-brownfield text-white'
        : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900'
    }`
  }

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden border-r border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
      <header className="flex items-center justify-between border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
            London Brownfield Sites
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Previously developed land register</p>
        </div>
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
          aria-label="Toggle dark mode"
        >
          {darkMode ? 'Light' : 'Dark'}
        </button>
      </header>

      <div className="grid grid-cols-2 gap-2 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
        <StatsCard label="Sites" value={stats.count.toLocaleString('en-GB')} />
        <StatsCard label="Total area" value={`${stats.totalAreaHectares.toFixed(1)} ha`} />
      </div>

      <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-5 py-3 dark:border-neutral-800">
        <div>
          <p className="text-sm text-neutral-700 dark:text-neutral-200">Within 1km of the Thames</p>
          {!thamesAvailable && <p className="text-xs text-neutral-400">River data unavailable</p>}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={nearThamesOnly}
          aria-label="Toggle sites within 1km of the Thames"
          disabled={!thamesAvailable}
          onClick={onToggleNearThames}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
            nearThamesOnly ? 'bg-brownfield' : 'bg-neutral-300 dark:bg-neutral-700'
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
              nearThamesOnly ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      <div className="border-b border-neutral-200 px-5 py-3 dark:border-neutral-800">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name or reference…"
          className="w-full rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
        />
      </div>

      {selectedFeature ? (
        <div className="overflow-y-auto px-5 py-4">
          <button
            type="button"
            onClick={() => onSelectSite(null)}
            className="mb-3 text-xs font-medium text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100"
          >
            ← Back to list
          </button>
          <SitePopup feature={selectedFeature} />

          <div className="mt-4">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
              Visual openness
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'openness' ? 'off' : 'openness')}
                className={modeButtonClass(analysisMode === 'openness')}
              >
                Grid
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'attractors' ? 'off' : 'attractors')}
                className={modeButtonClass(analysisMode === 'attractors')}
              >
                Attractor points
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'intensity' ? 'off' : 'intensity')}
                className={modeButtonClass(analysisMode === 'intensity')}
              >
                Intensity field
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'boundaries' ? 'off' : 'boundaries')}
                className={modeButtonClass(analysisMode === 'boundaries')}
              >
                Boundaries
              </button>
            </div>
          </div>

          <div className="mt-3">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
              Solar exposure
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'solar' ? 'off' : 'solar')}
                className={modeButtonClass(analysisMode === 'solar')}
              >
                Grid
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'solarAttractors' ? 'off' : 'solarAttractors')}
                className={modeButtonClass(analysisMode === 'solarAttractors')}
              >
                Attractor points
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'solarIntensity' ? 'off' : 'solarIntensity')}
                className={modeButtonClass(analysisMode === 'solarIntensity')}
              >
                Intensity field
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'solarBoundaries' ? 'off' : 'solarBoundaries')}
                className={modeButtonClass(analysisMode === 'solarBoundaries')}
              >
                Boundaries
              </button>
            </div>
          </div>

          <div className="mt-3">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
              Wind exposure
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'wind' ? 'off' : 'wind')}
                className={modeButtonClass(analysisMode === 'wind')}
              >
                Grid
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'windAttractors' ? 'off' : 'windAttractors')}
                className={modeButtonClass(analysisMode === 'windAttractors')}
              >
                Attractor points
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'windIntensity' ? 'off' : 'windIntensity')}
                className={modeButtonClass(analysisMode === 'windIntensity')}
              >
                Intensity field
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'windBoundaries' ? 'off' : 'windBoundaries')}
                className={modeButtonClass(analysisMode === 'windBoundaries')}
              >
                Boundaries
              </button>
            </div>
          </div>

          <div className="mt-3">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
              Surface temperature
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'temperature' ? 'off' : 'temperature')}
                className={modeButtonClass(analysisMode === 'temperature')}
              >
                Grid
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetAnalysisMode(analysisMode === 'temperatureAttractors' ? 'off' : 'temperatureAttractors')
                }
                className={modeButtonClass(analysisMode === 'temperatureAttractors')}
              >
                Attractor points
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetAnalysisMode(analysisMode === 'temperatureIntensity' ? 'off' : 'temperatureIntensity')
                }
                className={modeButtonClass(analysisMode === 'temperatureIntensity')}
              >
                Intensity field
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetAnalysisMode(analysisMode === 'temperatureBoundaries' ? 'off' : 'temperatureBoundaries')
                }
                className={modeButtonClass(analysisMode === 'temperatureBoundaries')}
              >
                Boundaries
              </button>
            </div>
          </div>

          <div className="mt-3">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
              Night experience
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'night' ? 'off' : 'night')}
                className={modeButtonClass(analysisMode === 'night')}
              >
                Grid
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'nightAttractors' ? 'off' : 'nightAttractors')}
                className={modeButtonClass(analysisMode === 'nightAttractors')}
              >
                Attractor points
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'nightIntensity' ? 'off' : 'nightIntensity')}
                className={modeButtonClass(analysisMode === 'nightIntensity')}
              >
                Intensity field
              </button>
              <button
                type="button"
                onClick={() => onSetAnalysisMode(analysisMode === 'nightBoundaries' ? 'off' : 'nightBoundaries')}
                className={modeButtonClass(analysisMode === 'nightBoundaries')}
              >
                Boundaries
              </button>
            </div>
          </div>

          {analysisMode !== 'off' && (
            <div className="mt-3 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
              {analysisStatus === 'loading' && (
                <p className="text-xs text-neutral-400">Analysing 20m grid…</p>
              )}
              {analysisStatus === 'error' && (
                <p className="text-xs text-neutral-400">Building data unavailable — try again shortly.</p>
              )}
              {analysisStatus === 'empty' && (
                <p className="text-xs text-neutral-400">Site too small or narrow to grid at 20m.</p>
              )}
              {analysisStatus === 'too-large' && (
                <p className="text-xs text-neutral-400">Site is too large for a live 20m grid analysis.</p>
              )}
              {analysisStatus === 'ready' && analysis && (
                <>
                  <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                    {view === 'grid'
                      ? `${analysis.features.length} cells · 20m grid`
                      : `${attractorCount} attractor point${attractorCount === 1 ? '' : 's'} · dashed ring = 20m radius`}
                  </p>
                  {view === 'grid' && dataset === 'openness' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #081018 0%, #00638d 55%, #00ddff 95%, #ffffff 100%)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>Low openness</span>
                        <span>White = top 5%</span>
                      </div>
                    </div>
                  )}
                  {view === 'grid' && dataset === 'solar' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #1a0f00 0%, #b35900 55%, #ff9900 95%, #ffffff 100%)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>Low solar exposure</span>
                        <span>White = top 5%</span>
                      </div>
                    </div>
                  )}
                  {view === 'grid' && dataset === 'wind' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #04120f 0%, #0d8a72 55%, #5cf2c4 95%, #ffffff 100%)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>Low wind exposure</span>
                        <span>White = top 5%</span>
                      </div>
                    </div>
                  )}
                  {view === 'grid' && dataset === 'temperature' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #1a0000 0%, #990000 55%, #ff3333 95%, #ffffff 100%)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>Low surface temperature</span>
                        <span>White = top 5%</span>
                      </div>
                    </div>
                  )}
                  {view === 'grid' && dataset === 'night' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #1a0012 0%, #a3005c 55%, #ff5cb3 95%, #ffffff 100%)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>Low night experience</span>
                        <span>White = top 5%</span>
                      </div>
                    </div>
                  )}
                  {view === 'attractors' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #000000, #ffffff)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>{HIGH_OPENNESS_THRESHOLD.toFixed(1)}</span>
                        <span>1.0</span>
                      </div>
                    </div>
                  )}
                  {view === 'intensity' && (
                    <div>
                      <div
                        className="h-2 w-full rounded-full"
                        style={{ background: 'linear-gradient(to right, #595959, #99e6ff)' }}
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-neutral-400">
                        <span>{INTENSITY_THRESHOLD.toFixed(1)} · smaller circle</span>
                        <span>1.0 · larger circle</span>
                      </div>
                      <p className="mt-1.5 text-[10px] text-neutral-400">Pink dots = attractor points</p>
                    </div>
                  )}
                  {view === 'boundaries' && (
                    <div>
                      <div className="h-2 w-full rounded-full border border-[#00ddff]" />
                      <p className="mt-1 text-[10px] text-neutral-400">
                        Outline = merged, smoothed edge of cells at/above {INTENSITY_THRESHOLD.toFixed(1)}
                      </p>
                      <p className="mt-1 text-[10px] text-neutral-400">Pink dots = attractor points</p>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <ul className="flex-1 overflow-y-auto">
          {filtered.length === 0 && (
            <li className="px-5 py-6 text-sm text-neutral-400">No sites match your search.</li>
          )}
          {filtered.map((feature) => (
            <li key={feature.id}>
              <button
                type="button"
                onClick={() => onSelectSite(feature.id)}
                className="flex w-full flex-col items-start gap-0.5 border-b border-neutral-100 px-5 py-3 text-left hover:bg-neutral-50 dark:border-neutral-900 dark:hover:bg-neutral-900"
              >
                <span className="text-sm font-medium text-neutral-800 dark:text-neutral-100">
                  {getSiteName(feature)}
                </span>
                <span className="text-xs text-neutral-400">
                  {getSiteAreaHectares(feature)?.toFixed(2) ?? '—'} ha
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
