/** Detect the host OS platform from browser navigator globals without Node `process`. */
export function detectHostPlatform(): NodeJS.Platform {
  if (typeof navigator === 'undefined') return 'win32'
  const raw = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase()
  if (raw.includes('mac') || raw.includes('darwin')) return 'darwin'
  if (raw.includes('linux')) return 'linux'
  return 'win32'
}
