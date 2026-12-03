export default function Legend() {
  return (
    <div className="pointer-events-none absolute bottom-4 left-4 z-[1000] rounded-md border border-neutral-200 bg-white/90 px-3 py-2 text-xs text-neutral-600 shadow-sm backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/90 dark:text-neutral-300">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-sm border border-brownfield bg-brownfield-light/40" />
        <span>Brownfield site</span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span className="h-3 w-3 rounded-sm border-2 border-neutral-800 bg-brownfield-light/60 dark:border-neutral-100" />
        <span>Selected</span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span className="h-0.5 w-3 rounded-sm bg-blue-600" />
        <span>River Thames</span>
      </div>
    </div>
  )
}
