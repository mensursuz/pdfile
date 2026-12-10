export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-lg font-bold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" className="fill-primary" />
        <path d="M10 7h8l5 5v13H10z" fill="#fff" />
        <path d="M18 7v5h5" fill="#f6b3b1" />
      </svg>
      <span>pdf<span className="text-primary">ile</span></span>
    </span>
  )
}
