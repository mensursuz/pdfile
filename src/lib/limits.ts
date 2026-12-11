const MB = 1024 * 1024

export const LIMITS = {
  desktop: { bytes: 100 * MB, pages: 500 },
  mobile: { bytes: 30 * MB, pages: 150 },
} as const

export function sizeWarning(totalBytes: number, pageCount: number, isMobile: boolean): 'large' | null {
  const l = isMobile ? LIMITS.mobile : LIMITS.desktop
  return totalBytes > l.bytes || pageCount > l.pages ? 'large' : null
}

export const isMobileViewport = () =>
  typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches
