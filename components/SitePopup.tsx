'use client'

import type { BrownfieldFeature } from '@/lib/types'
import { getSiteAreaHectares, getSiteName, getSiteOwnership, getSiteReference, getSiteStatus } from '@/lib/types'

interface SitePopupProps {
  feature: BrownfieldFeature
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="text-xs uppercase tracking-wide text-neutral-400">{label}</span>
      <span className="text-right text-sm text-neutral-700 dark:text-neutral-200">{value}</span>
    </div>
  )
}

export default function SitePopup({ feature }: SitePopupProps) {
  const name = getSiteName(feature)
  const reference = getSiteReference(feature)
  const area = getSiteAreaHectares(feature)
  const status = getSiteStatus(feature)
  const ownership = getSiteOwnership(feature)

  return (
    <div className="p-4">
      <h3 className="text-sm font-semibold leading-snug text-neutral-900 dark:text-neutral-50">{name}</h3>
      {reference && <p className="mt-0.5 text-xs text-neutral-400">Ref. {reference}</p>}

      <div className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        <Field label="Area" value={area !== null ? `${area.toFixed(2)} ha` : 'Unknown'} />
        {status && <Field label="Status" value={status} />}
        {ownership && <Field label="Ownership" value={ownership} />}
      </div>
    </div>
  )
}
