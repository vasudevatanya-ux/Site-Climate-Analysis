interface StatsCardProps {
  label: string
  value: string
  sublabel?: string
}

export default function StatsCard({ label, value, sublabel }: StatsCardProps) {
  return (
    <div className="rounded-md border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
      <p className="text-xs uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-neutral-900 dark:text-neutral-50">{value}</p>
      {sublabel && <p className="mt-0.5 text-xs text-neutral-400">{sublabel}</p>}
    </div>
  )
}
