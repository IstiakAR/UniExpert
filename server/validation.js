export function asString(value) {
  return typeof value === 'string' ? value : ''
}

export function parseId(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null

  const raw = String(value)
  if (!/^[1-9]\d{0,11}$/.test(raw)) return null

  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}

// Accepts a base64 data URL whose MIME type is in `allowedMimes`.
export function cleanDataUrl(value, allowedMimes, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength) return null
  const match = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match || !allowedMimes.has(match[1])) return null
  return { mimeType: match[1], data: value }
}
