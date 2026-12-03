interface LoaderProps {
  label?: string
}

export default function Loader({ label = 'Loading brownfield sites…' }: LoaderProps) {
  return (
    <div className="absolute inset-0 z-[1100] flex h-full w-full flex-col items-center justify-center gap-3 bg-neutral-50 dark:bg-neutral-950">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-800 dark:border-neutral-700 dark:border-t-neutral-100" />
      <p className="text-sm text-neutral-500 dark:text-neutral-400">{label}</p>
    </div>
  )
}
